import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import { reverseOrderSpend } from '../loyalty/loyalty.earn';
import { restoreRewards } from './restore-rewards';

/** How long after it was paid an order can still be voided as a duplicate. */
export const DUPLICATE_VOID_WINDOW_DAYS = 30;
/** Two entries of one sale are made close together: the other order must be within this of it. */
export const DUPLICATE_MATCH_WINDOW_HOURS = 24;

const HOUR = 60 * 60 * 1000;
const toNumber = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);

const CHECK_INCLUDE = {
  payments: true,
  onlineOrder: { select: { id: true } },
  _count: { select: { saleReturns: true } },
} satisfies Prisma.OrderInclude;

type CheckedOrder = Prisma.OrderGetPayload<{ include: typeof CHECK_INCLUDE }>;

/**
 * Voids a fully paid order that is a second entry of another paid order. The duplicate is kept, as
 * a voided order pointing at the one that stands. Its payment rows are removed, because the money
 * never existed and several reports add up payments without looking at their order; a copy is kept
 * on the order. Stock, wallet and loyalty effects are reversed.
 */
@Injectable()
export class DuplicateOrdersService {
  private readonly logger = new Logger(DuplicateOrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly walletService: WalletService,
  ) {}

  /** Why this order can never be voided as a duplicate, or null. */
  private blocker(order: CheckedOrder): string | null {
    if (order.status !== 'CLOSED_PAID') return 'Only a paid order can be voided as a duplicate';
    const paidAt = order.closedAt ?? order.createdAt;
    if (paidAt.getTime() < Date.now() - DUPLICATE_VOID_WINDOW_DAYS * 24 * HOUR) {
      return `An order can only be voided as a duplicate within ${DUPLICATE_VOID_WINDOW_DAYS} days of being paid`;
    }
    if (order.onlineOrder) return "An online order can't be voided as a duplicate";
    if (order.payments.some((p) => p.moniepointReference || p.paystackReference || p.paymentMethod === 'PAYSTACK')) {
      return 'The bank or payment provider confirmed money for this order, so it is not a duplicate entry';
    }
    if (order._count.saleReturns > 0) return "This sale has returns, so it can't be voided";
    return null;
  }

  /** Paid orders that could be the original of this one: same total, entered close to it. */
  async candidates(organizationId: string, id: string) {
    const order = await this.prisma.order.findFirst({ where: { id, organizationId }, include: CHECK_INCLUDE });
    if (!order) throw new NotFoundException('Order not found');
    const blocked = this.blocker(order);
    if (blocked) return { blocked, orders: [] };

    const orders = await this.prisma.order.findMany({
      where: {
        organizationId,
        id: { not: id },
        status: 'CLOSED_PAID',
        total: order.total,
        createdAt: {
          gte: new Date(order.createdAt.getTime() - DUPLICATE_MATCH_WINDOW_HOURS * HOUR),
          lte: new Date(order.createdAt.getTime() + DUPLICATE_MATCH_WINDOW_HOURS * HOUR),
        },
      },
      include: {
        table: { select: { name: true } },
        waiter: { select: { firstName: true } },
        createdBy: { select: { firstName: true } },
        items: { select: { itemName: true, quantity: true } },
        payments: { select: { paymentMethod: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      blocked: null,
      orders: orders.map((o) => ({
        id: o.id,
        tableName: o.table?.name ?? null,
        source: o.source,
        total: toNumber(o.total),
        createdAt: o.createdAt,
        staffName: o.waiter?.firstName ?? o.createdBy?.firstName ?? null,
        paymentMethods: [...new Set(o.payments.map((p) => p.paymentMethod))],
        items: o.items.map((i) => ({ name: i.itemName, quantity: toNumber(i.quantity) })),
      })),
    };
  }

  async voidDuplicate(organizationId: string, id: string, userId: string, originalId: string, reason: string) {
    if (id === originalId) throw new BadRequestException("An order can't be a duplicate of itself");
    const note = reason.trim();
    if (!note) throw new BadRequestException('Say why this order is a duplicate');

    const loyaltyCustomerId = await this.prisma.$transaction(
      async (tx) => {
        // Locked in a fixed order, so two people can't void each order as the other's duplicate.
        for (const lockId of [id, originalId].sort()) {
          await tx.$queryRaw`SELECT id FROM orders WHERE id = ${lockId} AND organization_id = ${organizationId} FOR UPDATE`;
        }
        const order = await tx.order.findFirst({ where: { id, organizationId }, include: CHECK_INCLUDE });
        const original = await tx.order.findFirst({ where: { id: originalId, organizationId } });
        if (!order || !original) throw new NotFoundException('Order not found');
        const blocked = this.blocker(order);
        if (blocked) throw new BadRequestException(blocked);
        if (original.status !== 'CLOSED_PAID') throw new BadRequestException('The original order must be a paid order');
        if (toNumber(original.total) !== toNumber(order.total)) {
          throw new BadRequestException('The two orders have different totals, so one is not a duplicate of the other');
        }
        if (Math.abs(original.createdAt.getTime() - order.createdAt.getTime()) > DUPLICATE_MATCH_WINDOW_HOURS * HOUR) {
          throw new BadRequestException(`The two orders must be within ${DUPLICATE_MATCH_WINDOW_HOURS} hours of each other`);
        }

        await this.returnWalletCharges(tx, organizationId, id, userId, note);
        await this.returnStock(tx, organizationId, id, userId);
        await restoreRewards(tx, { orderId: id });

        await tx.order.update({
          where: { id },
          data: {
            status: 'CANCELLED',
            amountPaid: 0,
            cancelledById: userId,
            cancelApprovedById: userId,
            cancelReason: `Duplicate of order #${originalId.slice(0, 8).toUpperCase()}: ${note}`,
            duplicateOfId: originalId,
            duplicateVoidedAt: new Date(),
            voidedPayments: order.payments.map((p) => ({
              id: p.id,
              amount: toNumber(p.amount),
              paymentMethod: p.paymentMethod,
              recordedById: p.recordedById,
              reference: p.reference,
              notes: p.notes,
              createdAt: p.createdAt.toISOString(),
            })),
          },
        });
        await tx.payment.deleteMany({ where: { orderId: id, organizationId } });
        return order.customerId;
      },
      { timeout: 15_000, maxWait: 5_000 },
    );

    if (loyaltyCustomerId) {
      await reverseOrderSpend(this.prisma, id, loyaltyCustomerId, { actorId: userId, note }).catch((err) =>
        this.logger.error(`Loyalty reversal failed for order ${id}: ${(err as Error).message}`),
      );
    }
    this.logger.log(`Order ${id} voided as a duplicate of ${originalId} by ${userId}`);
    return { message: 'Order voided as a duplicate' };
  }

  // Each refund references the charge it reverses, which is how reports know to skip that charge.
  private async returnWalletCharges(tx: Prisma.TransactionClient, organizationId: string, orderId: string, userId: string, note: string) {
    const debits = await tx.walletTransaction.findMany({ where: { organizationId, orderId, type: 'ORDER_DEBIT' } });
    if (debits.length === 0) return;
    const reversed = new Set(
      (
        await tx.walletTransaction.findMany({
          where: { organizationId, type: 'REFUND', reference: { in: debits.map((d) => d.id) } },
          select: { reference: true },
        })
      ).map((r) => r.reference),
    );
    for (const debit of debits) {
      if (reversed.has(debit.id)) continue;
      await this.walletService.credit(tx, organizationId, debit.customerId, userId, {
        amount: Math.abs(toNumber(debit.amount)),
        type: 'REFUND',
        orderId,
        reference: debit.id,
        notes: `Duplicate order voided: ${note}`,
      });
    }
  }

  // Puts back the net of what this order took from stock, both counted goods and recipe ingredients.
  private async returnStock(tx: Prisma.TransactionClient, organizationId: string, orderId: string, userId: string) {
    const movements = await tx.stockMovement.findMany({ where: { organizationId, orderId } });
    const net = new Map<string, number>();
    for (const m of movements) net.set(m.inventoryItemId, (net.get(m.inventoryItemId) ?? 0) + toNumber(m.quantity));

    for (const [inventoryItemId, quantity] of net) {
      const back = -Math.round(quantity * 100) / 100;
      if (back <= 0) continue;
      const item = await tx.inventoryItem.update({
        where: { id: inventoryItemId },
        data: { onHandQuantity: { increment: back } },
      });
      const after = toNumber(item.onHandQuantity);
      await tx.stockMovement.create({
        data: {
          organizationId,
          inventoryItemId,
          orderId,
          type: 'ADJUSTMENT',
          quantity: back,
          onHandBefore: after - back,
          onHandAfter: after,
          notes: 'Duplicate order voided',
          createdById: userId,
        },
      });
    }
  }
}
