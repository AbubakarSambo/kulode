import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { WriteOffInvoiceDto } from './dto';

const round2 = (n: number) => Math.round(n * 100) / 100;
const WRITE_OFF_STATUSES = ['SENT', 'OVERDUE', 'PARTIALLY_PAID'];

/**
 * Writing off the balance of an invoice the customer will never fully pay (a dispute settled for less,
 * goodwill, bad debt). The invoice and the payments already received are left alone; the amount agreed
 * not to collect is its own record, and the invoice's payable total comes down by that amount. That keeps
 * every balance in the app (total minus paid) right without each place having to know about write-offs.
 * The original invoiced amount is always total + writtenOffAmount, and a write-off can be reversed.
 */
@Injectable()
export class InvoiceWriteOffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
  ) {}

  async writeOff(invoiceId: string, organizationId: string, actorId: string, dto: WriteOffInvoiceDto) {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId, deletedAt: null } });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (!WRITE_OFF_STATUSES.includes(invoice.status)) {
        throw new BadRequestException('Only an invoice that has been sent and still has a balance can be written off');
      }
      const total = Number(invoice.total);
      const paid = Number(invoice.amountPaid);
      if (paid <= 0) {
        // Nothing was ever received, so this is a cancellation, not a write-off.
        throw new BadRequestException('Nothing has been paid on this invoice. Cancel it instead.');
      }
      const balance = round2(total - paid);
      if (balance <= 0) throw new BadRequestException('This invoice has no balance to write off');

      const amount = round2(dto.amount ?? balance);
      if (amount <= 0 || amount > balance) {
        throw new BadRequestException(`The amount must be between 0.01 and the balance of ${balance}`);
      }

      const newTotal = round2(total - amount);
      const settled = paid >= newTotal - 0.005;

      // Conditional on the invoice still being exactly as read: a payment arriving at the same moment
      // (a Paystack webhook, say) must not be written over.
      const res = await tx.invoice.updateMany({
        where: { id: invoiceId, organizationId, total: invoice.total, amountPaid: invoice.amountPaid },
        data: {
          total: newTotal,
          writtenOffAmount: round2(Number(invoice.writtenOffAmount) + amount),
          ...(settled
            ? { status: 'PAID', paymentUrl: null, paystackReference: null, paystackAccessCode: null }
            : {}),
        },
      });
      if (res.count !== 1) throw new ConflictException('The invoice changed while you were writing it off. Please try again.');

      const record = await tx.invoiceWriteOff.create({
        data: { organizationId, invoiceId, amount, reason: dto.reason, note: dto.note?.trim() || null, createdById: actorId },
      });

      // A settled invoice is a sold one: stock held for it is now taken, exactly as when the last payment lands.
      if (settled) await this.inventory.deductOnPayment(tx, invoiceId, organizationId);

      return { writeOff: record, status: settled ? 'PAID' : invoice.status, total: newTotal, writtenOffAmount: round2(Number(invoice.writtenOffAmount) + amount) };
    });
  }

  async undo(invoiceId: string, writeOffId: string, organizationId: string, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.invoiceWriteOff.findFirst({ where: { id: writeOffId, invoiceId, organizationId } });
      if (!record) throw new NotFoundException('Write-off not found');
      if (record.reversedAt) throw new BadRequestException('This write-off has already been reversed');

      const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, organizationId, deletedAt: null } });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status === 'CANCELLED') throw new BadRequestException('This invoice is cancelled');

      const amount = Number(record.amount);
      const newTotal = round2(Number(invoice.total) + amount);
      const wasPaid = invoice.status === 'PAID';

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          total: newTotal,
          writtenOffAmount: Math.max(0, round2(Number(invoice.writtenOffAmount) - amount)),
          // Money is owed again: back to partially paid (the balance is real).
          ...(wasPaid && Number(invoice.amountPaid) < newTotal - 0.005 ? { status: 'PARTIALLY_PAID' } : {}),
        },
      });
      await tx.invoiceWriteOff.update({ where: { id: writeOffId }, data: { reversedAt: new Date(), reversedById: actorId } });

      if (wasPaid && Number(invoice.amountPaid) < newTotal - 0.005) {
        await this.inventory.reversePaymentDeduction(tx, invoiceId, organizationId);
      }
      return { status: wasPaid && Number(invoice.amountPaid) < newTotal - 0.005 ? 'PARTIALLY_PAID' : invoice.status, total: newTotal };
    });
  }

  async list(invoiceId: string, organizationId: string) {
    const invoice = await this.prisma.invoice.findFirst({ where: { id: invoiceId, organizationId, deletedAt: null }, select: { id: true } });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return this.prisma.invoiceWriteOff.findMany({ where: { invoiceId, organizationId }, orderBy: { createdAt: 'desc' } });
  }
}
