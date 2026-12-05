import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePaymentDto, UpdatePaymentDto, PaymentFilterDto, PosPaymentFilterDto } from './dto';
import { paginate } from '../../common';
import { InventoryService } from '../inventory/inventory.service';

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private inventoryService: InventoryService,
  ) {}

  async findAll(organizationId: string, filter: PaymentFilterDto) {
    const { page = 1, limit = 20, paymentMethod, invoiceId, startDate, endDate } = filter;
    const skip = (page - 1) * limit;

    const where: Prisma.PaymentWhereInput = { organizationId };

    if (paymentMethod) {
      where.paymentMethod = paymentMethod;
    }

    if (invoiceId) {
      where.invoiceId = invoiceId;
    }

    if (startDate || endDate) {
      where.paymentDate = {};
      if (startDate) {
        where.paymentDate.gte = startDate;
      }
      if (endDate) {
        where.paymentDate.lte = endDate;
      }
    }

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        skip,
        take: limit,
        // paymentDate is date-only (@db.Date) — every payment made today ties on it, so without a
        // secondary key same-day rows have no guaranteed order even though the UI shows their
        // actual time via createdAt. This keeps the two in sync.
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true, 
              total: true,
              client: {
                select: { id: true, name: true }
              }
            },
          },
          recordedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    return paginate(payments, total, page, limit);
  }

  // POS (order-linked) payments, kept separate from invoice payments deliberately — orderId is
  // never set alongside invoiceId (see Payment.orderId/invoiceId in schema.prisma), and mixing the
  // two in one list meant order-linked rows (Moniepoint pushes/transfers, cash at the till, etc.)
  // rendered with a dead invoice link in the invoice-oriented /payments UI.
  async findAllPos(organizationId: string, filter: PosPaymentFilterDto) {
    const { page = 1, limit = 20, paymentMethod, orderId, startDate, endDate } = filter;
    const skip = (page - 1) * limit;

    const where: Prisma.PaymentWhereInput = { organizationId, orderId: { not: null } };

    if (paymentMethod) {
      where.paymentMethod = paymentMethod;
    }

    if (orderId) {
      where.orderId = orderId;
    }

    if (startDate || endDate) {
      where.paymentDate = {};
      if (startDate) {
        where.paymentDate.gte = startDate;
      }
      if (endDate) {
        where.paymentDate.lte = endDate;
      }
    }

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        skip,
        take: limit,
        // See findAll's comment on this same pairing — paymentDate alone ties within a day.
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          order: {
            select: {
              id: true,
              source: true,
              status: true,
              total: true,
              table: { select: { id: true, name: true } },
              customer: { select: { id: true, name: true } },
            },
          },
          recordedBy: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    return paginate(payments, total, page, limit);
  }

  async findOne(id: string, organizationId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, organizationId },
      include: {
        invoice: {
          include: {
            client: {
              select: { id: true, name: true },
            },
          },
        },
        recordedBy: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    return payment;
  }

  async createForInvoice(
    invoiceId: string,
    organizationId: string,
    userId: string,
    dto: CreatePaymentDto,
  ) {
    // Verify invoice exists and belongs to organization
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId, deletedAt: null },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    if (invoice.status === 'CANCELLED') {
      throw new BadRequestException('Cannot add payment to cancelled invoice');
    }

    if (invoice.status === 'DRAFT') {
      throw new BadRequestException('Cannot add payment to draft invoice');
    }

    // Check if payment amount exceeds remaining balance
    const remainingBalance = Number(invoice.total) - Number(invoice.amountPaid);
    if (dto.amount > remainingBalance) {
      throw new BadRequestException(
        `Payment amount exceeds remaining balance of ${remainingBalance}`,
      );
    }

    // Create payment and update invoice in a transaction
    const result = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: {
          organizationId,
          invoiceId,
          recordedById: userId,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod,
          paymentDate: dto.paymentDate,
          reference: dto.reference,
          notes: dto.notes,
        },
        include: {
          invoice: {
            select: { id: true, invoiceNumber: true },
          },
        },
      });

      // Update invoice amount paid and status
      const newAmountPaid = Number(invoice.amountPaid) + dto.amount;
      const newStatus = newAmountPaid >= Number(invoice.total) ? 'PAID' : 'PARTIALLY_PAID';

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: newAmountPaid,
          status: newStatus,
          // Clear payment link so a new one can be generated for next installment
          paymentUrl: null,
          paystackReference: null,
          paystackAccessCode: null,
        },
      });

      // Deduct inventory stock if invoice is now fully PAID
      if (newStatus === 'PAID') {
        await this.inventoryService.deductOnPayment(tx, invoiceId, organizationId);
      }

      return payment;
    });

    return result;
  }

  // A write-off was agreed on top of the payments received. Changing those payments would leave it
  // describing a balance that no longer exists, so it has to be reversed first.
  private assertNoWriteOff(invoice: { writtenOffAmount?: unknown }) {
    if (Number(invoice.writtenOffAmount ?? 0) > 0) {
      throw new BadRequestException('This invoice has a write-off. Reverse the write-off before changing its payments.');
    }
  }

  async update(id: string, organizationId: string, dto: UpdatePaymentDto) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, organizationId },
      include: { invoice: true },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (!payment.invoice) {
      throw new BadRequestException('This payment is not linked to an invoice');
    }

    // If amount is changing, update invoice transactionally
    if (dto.amount !== undefined && dto.amount !== Number(payment.amount)) {
      this.assertNoWriteOff(payment.invoice);
      const oldAmount = Number(payment.amount);
      const newAmount = dto.amount;
      const invoice = payment.invoice;

      // Calculate remaining balance: what the invoice can still accept
      const remainingBalance =
        Number(invoice.total) - Number(invoice.amountPaid) + oldAmount;

      if (newAmount > remainingBalance) {
        throw new BadRequestException(
          `Payment amount exceeds remaining balance of ${remainingBalance}`,
        );
      }

      return this.prisma.$transaction(async (tx) => {
        const updated = await tx.payment.update({
          where: { id },
          data: {
            ...dto,
            paymentDate: dto.paymentDate ? new Date(dto.paymentDate) : undefined,
          },
          include: {
            invoice: {
              select: { id: true, invoiceNumber: true },
            },
          },
        });

        const newAmountPaid =
          Number(invoice.amountPaid) - oldAmount + newAmount;
        let newStatus = invoice.status;

        if (newAmountPaid >= Number(invoice.total)) {
          newStatus = 'PAID';
        } else if (newAmountPaid > 0) {
          newStatus = 'PARTIALLY_PAID';
        } else {
          newStatus = 'SENT';
        }

        await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            amountPaid: Math.max(0, newAmountPaid),
            status: newStatus,
          },
        });

        return updated;
      });
    }

    // No amount change — simple update
    return this.prisma.payment.update({
      where: { id },
      data: {
        ...dto,
        paymentDate: dto.paymentDate ? new Date(dto.paymentDate) : undefined,
      },
      include: {
        invoice: {
          select: { id: true, invoiceNumber: true },
        },
      },
    });
  }

  async remove(id: string, organizationId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, organizationId },
      include: { invoice: true },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (!payment.invoice || !payment.invoiceId) {
      throw new BadRequestException('This payment is not linked to an invoice');
    }
    const invoiceId = payment.invoiceId;
    const invoice = payment.invoice;
    this.assertNoWriteOff(invoice);

    // Update invoice and delete payment in transaction
    await this.prisma.$transaction(async (tx) => {
      // Update invoice amount paid
      const newAmountPaid = Number(invoice.amountPaid) - Number(payment.amount);
      let newStatus = invoice.status;

      if (newAmountPaid <= 0) {
        newStatus = 'SENT';
      } else if (newAmountPaid < Number(invoice.total)) {
        newStatus = 'PARTIALLY_PAID';
      }

      // If invoice was PAID and is no longer PAID, reverse inventory deduction and re-reserve
      if (invoice.status === 'PAID' && newStatus !== 'PAID') {
        await this.inventoryService.reversePaymentDeduction(
          tx,
          invoiceId,
          invoice.organizationId,
        );
      }

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: Math.max(0, newAmountPaid),
          status: newStatus,
        },
      });

      await tx.payment.delete({ where: { id } });
    });

    return { message: 'Payment deleted successfully' };
  }

  async getReceiptData(id: string, organizationId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { id, organizationId },
      include: {
        invoice: {
          include: {
            client: {
              select: {
                name: true,
                email: true,
                phone: true,
                address: true,
              },
            },
          },
        },
        organization: {
          select: {
            name: true,
            email: true,
            phone: true,
            address: true,
            logo: true,
          },
        },
      },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    if (!payment.invoice) {
      throw new BadRequestException('This payment is not linked to an invoice');
    }

    return {
      receiptNumber: `RCP-${payment.id.slice(0, 8).toUpperCase()}`,
      paymentDate: payment.paymentDate,
      amount: Number(payment.amount),
      paymentMethod: payment.paymentMethod,
      reference: payment.reference,
      notes: payment.notes,
      invoice: {
        invoiceNumber: payment.invoice.invoiceNumber,
        total: Number(payment.invoice.total),
      },
      client: {
        name: payment.invoice.client.name,
        email: payment.invoice.client.email,
        phone: payment.invoice.client.phone,
        address: payment.invoice.client.address,
      },
      organization: {
        name: payment.organization.name,
        email: payment.organization.email,
        phone: payment.organization.phone,
        address: payment.organization.address,
        logo: payment.organization.logo,
      },
    };
  }
}
