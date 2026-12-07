import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { Prisma, WalletTransactionType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { paginate, runIdempotent } from '../../common';
import { SheetSyncService } from '../sheet-sync';
import { TopUpWalletDto, AdjustWalletDto, WalletTransactionFilterDto, TOPUP_PAYMENT_METHOD_LABELS } from './dto';

function toNumber(val: Prisma.Decimal | number): number {
  return typeof val === 'number' ? val : Number(val);
}

interface ApplyMovementParams {
  approvedById?: string;
  signedDelta: number;
  type: WalletTransactionType;
  orderId?: string;
  paymentId?: string;
  reference?: string;
  notes?: string;
  paymentMethod?: string;
}

@Injectable()
export class WalletService {
  constructor(
    private prisma: PrismaService,
    private sheetSync: SheetSyncService,
  ) {}

  async getBalance(organizationId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { id: true, walletBalance: true, creditLimit: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return {
      customerId: customer.id,
      balance: toNumber(customer.walletBalance),
      creditLimit: toNumber(customer.creditLimit),
    };
  }

  async listTransactions(
    organizationId: string,
    customerId: string,
    filter: WalletTransactionFilterDto,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const { page = 1, limit = 20, type } = filter;
    const skip = (page - 1) * limit;
    const where: Prisma.WalletTransactionWhereInput = {
      organizationId,
      customerId,
      ...(type && { type }),
    };

    const [transactions, total] = await Promise.all([
      this.prisma.walletTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          createdBy: { select: { id: true, firstName: true, lastName: true } },
          approvedBy: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.walletTransaction.count({ where }),
    ]);

    return paginate(transactions, total, page, limit);
  }

  /**
   * Core ledger write: reads the current balance inside the caller's transaction, applies the
   * signed delta, and writes both the new Customer.walletBalance and the WalletTransaction row
   * atomically. This is the only place that ever mutates walletBalance — every credit/debit
   * anywhere in the app (top-up, manual adjustment, order settlement) goes through here, so the
   * cached balance can never drift from the sum of its ledger rows.
   */
  private async applyMovement(
    tx: Prisma.TransactionClient,
    organizationId: string,
    customerId: string,
    userId: string,
    params: ApplyMovementParams,
  ) {
    const customer = await tx.customer.findFirst({ where: { id: customerId, organizationId } });
    if (!customer) throw new NotFoundException('Customer not found');

    const balanceBefore = toNumber(customer.walletBalance);
    const balanceAfter = Math.round((balanceBefore + params.signedDelta) * 100) / 100;

    await tx.customer.update({
      where: { id: customerId },
      data: { walletBalance: balanceAfter },
    });

    const transaction = await tx.walletTransaction.create({
      data: {
        organizationId,
        customerId,
        type: params.type,
        amount: params.signedDelta,
        balanceBefore,
        balanceAfter,
        orderId: params.orderId,
        paymentId: params.paymentId,
        createdById: userId,
        approvedById: params.approvedById,
        reference: params.reference,
        notes: params.notes,
        paymentMethod: params.paymentMethod,
      },
    });

    const createdBy = await tx.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });

    await this.sheetSync.enqueue(tx, organizationId, 'WALLET_TRANSACTIONS', [
      transaction.id,
      transaction.createdAt.toISOString(),
      customer.name,
      transaction.type,
      toNumber(transaction.amount),
      balanceBefore,
      balanceAfter,
      params.orderId ?? '',
      createdBy ? `${createdBy.firstName} ${createdBy.lastName}` : '',
      params.notes ?? '',
    ]);

    return transaction;
  }

  /**
   * Debits a customer's wallet. Allowed to go negative, but only up to their
   * admin-granted `creditLimit` — beyond that the payment is rejected. Any role can
   * spend against an existing credit limit; only an ADMIN/SUPER_ADMIN can raise one
   * (see CustomersController#updateCredit).
   */
  async debit(
    tx: Prisma.TransactionClient,
    organizationId: string,
    customerId: string,
    userId: string,
    params: {
      amount: number;
      type: WalletTransactionType;
      orderId?: string;
      paymentId?: string;
      reference?: string;
      notes?: string;
      requireCreditApproval?: boolean;
      approvedById?: string;
    },
  ) {
    const { requireCreditApproval, approvedById, ...movement } = params;
    const customer = await tx.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { walletBalance: true, creditLimit: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const balanceAfter = toNumber(customer.walletBalance) - Math.abs(params.amount);
    if (balanceAfter < 0 && Math.abs(balanceAfter) > toNumber(customer.creditLimit)) {
      throw new BadRequestException(
        'This customer does not have enough wallet balance or approved credit to cover this payment',
      );
    }

    // Checked here, against the balance this charge is actually applied to.
    const onCredit = balanceAfter < 0;
    if (onCredit && requireCreditApproval && !approvedById) {
      throw new ForbiddenException({
        statusCode: 403,
        code: 'APPROVAL_REQUIRED',
        message: 'A supervisor or manager needs to approve this with their PIN',
      });
    }

    return this.applyMovement(tx, organizationId, customerId, userId, {
      ...movement,
      ...(onCredit && requireCreditApproval && { approvedById }),
      signedDelta: -Math.abs(params.amount),
    });
  }

  /** Credits a customer's wallet. */
  async credit(
    tx: Prisma.TransactionClient,
    organizationId: string,
    customerId: string,
    userId: string,
    params: {
      amount: number;
      type: WalletTransactionType;
      orderId?: string;
      paymentId?: string;
      reference?: string;
      notes?: string;
      paymentMethod?: string;
    },
  ) {
    return this.applyMovement(tx, organizationId, customerId, userId, {
      ...params,
      signedDelta: Math.abs(params.amount),
    });
  }

  async topUp(organizationId: string, customerId: string, userId: string, dto: TopUpWalletDto) {
    return runIdempotent(
      this.prisma,
      organizationId,
      'WALLET_TOPUP',
      dto.clientRequestId,
      (tx) =>
        this.credit(tx, organizationId, customerId, userId, {
          amount: dto.amount,
          type: 'TOPUP',
          paymentMethod: dto.paymentMethod,
          reference: dto.reference,
          notes: dto.notes ?? `Top-up via ${TOPUP_PAYMENT_METHOD_LABELS[dto.paymentMethod] ?? dto.paymentMethod}`,
        }),
    );
  }

  async adjust(organizationId: string, customerId: string, userId: string, dto: AdjustWalletDto) {
    return runIdempotent(
      this.prisma,
      organizationId,
      'WALLET_ADJUST',
      dto.clientRequestId,
      (tx) =>
        this.applyMovement(tx, organizationId, customerId, userId, {
          signedDelta: dto.amount,
          type: 'ADJUSTMENT',
          notes: dto.reason,
        }),
    );
  }
}
