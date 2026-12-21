import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import { PrintingService } from '../printers';
import type { ReturnReceipt } from '../printers';
import { runIdempotent } from '../../common';
import { OrdersService } from './orders.service';
import { ReturnItemsDto } from './dto/return-items.dto';
import { computeReturnRefund } from './sale-return-math';

const toNumber = (v: Prisma.Decimal | number | null | undefined) => Number(v ?? 0);
const kobo = (v: Prisma.Decimal | number | null | undefined) => Math.round(toNumber(v) * 100);

/**
 * Goods coming back after a paid retail sale. The sale is never edited: a return is its own record
 * (SaleReturn) pointing at it. In one transaction the returned goods go back on the shelf or are
 * written off, and the money goes back either as a negative Payment (cash, transfer, card: this is
 * what lowers the shift's expected takings) or as store credit in the customer's wallet.
 *
 * There is no time limit: a return can be made on any paid retail order, however old.
 */
@Injectable()
export class SaleReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly walletService: WalletService,
    private readonly printingService: PrintingService,
  ) {}

  /** Returns already made on an order, newest first, with the names of who made and approved them. */
  async listForOrder(organizationId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, organizationId }, select: { id: true } });
    if (!order) throw new NotFoundException('Order not found');
    const returns = await this.prisma.saleReturn.findMany({
      where: { orderId, organizationId },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    });
    const userIds = [...new Set(returns.flatMap((r) => [r.createdById, r.approvedById]))];
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameOf = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
    return returns.map((r) => ({
      id: r.id,
      reason: r.reason,
      refundMethod: r.refundMethod,
      refundAmount: toNumber(r.refundAmount),
      createdAt: r.createdAt,
      createdBy: nameOf.get(r.createdById) ?? null,
      approvedBy: nameOf.get(r.approvedById) ?? null,
      lines: r.lines.map((l) => ({
        id: l.id,
        orderItemId: l.orderItemId,
        itemName: l.itemName,
        quantity: toNumber(l.quantity),
        refundAmount: toNumber(l.refundAmount),
        restocked: l.restocked,
      })),
    }));
  }

  /** What the return receipt shows, for printing in the browser or on a receipt printer. */
  async getReturnReceipt(organizationId: string, orderId: string, returnId: string): Promise<ReturnReceipt> {
    const saleReturn = await this.prisma.saleReturn.findFirst({
      where: { id: returnId, orderId, organizationId },
      include: {
        lines: true,
        order: { select: { id: true, customer: { select: { name: true, phone: true } } } },
        organization: {
          select: { name: true, email: true, phone: true, address: true, currency: true, receiptFooterMessage: true },
        },
      },
    });
    if (!saleReturn) throw new NotFoundException('Return not found');
    const users = await this.prisma.user.findMany({
      where: { id: { in: [saleReturn.createdById, saleReturn.approvedById] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const nameOf = (id: string) => {
      const u = users.find((x) => x.id === id);
      return u ? `${u.firstName} ${u.lastName}`.trim() : null;
    };
    return {
      returnNumber: saleReturn.id.slice(0, 8).toUpperCase(),
      receiptNumber: `ORD-${saleReturn.order.id.slice(0, 5).toUpperCase()}`,
      createdAt: saleReturn.createdAt,
      customer: saleReturn.order.customer,
      handledBy: nameOf(saleReturn.createdById),
      approvedBy: nameOf(saleReturn.approvedById),
      reason: saleReturn.reason,
      refundMethod: saleReturn.refundMethod,
      lines: saleReturn.lines.map((l) => ({
        name: l.itemName,
        quantity: toNumber(l.quantity),
        amount: toNumber(l.refundAmount),
        restocked: l.restocked,
      })),
      refundAmount: toNumber(saleReturn.refundAmount),
      vatAmount: toNumber(saleReturn.vatAmount),
      organization: saleReturn.organization,
    };
  }

  /** Sends the return receipt to the bill printers. `queued: false` means print it in the browser instead. */
  async printReturnReceipt(organizationId: string, orderId: string, returnId: string) {
    const receipt = await this.getReturnReceipt(organizationId, orderId, returnId);
    return this.printingService.queueReturnReceipt(organizationId, receipt, orderId);
  }

  async returnItems(
    organizationId: string,
    orderId: string,
    actor: { id: string; roles: string[] },
    dto: ReturnItemsDto,
  ) {
    const ids = dto.items.map((l) => l.itemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Duplicate item in return');

    const [org, order] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: organizationId }, select: { posMode: true } }),
      this.prisma.order.findFirst({
        where: { id: orderId, organizationId },
        include: { items: true, payments: true },
      }),
    ]);
    if (!order) throw new NotFoundException('Order not found');
    if (org?.posMode !== 'RETAIL') throw new BadRequestException('Returns are for retail sales');
    if (order.status !== 'CLOSED_PAID') throw new BadRequestException('Only a paid sale can have items returned');

    const refundMethod = dto.refundMethod.trim();
    const isStoreCredit = refundMethod === 'WALLET';
    if (isStoreCredit && !order.customerId) {
      throw new BadRequestException('Store credit needs a customer on the sale. Attach one first, or refund another way');
    }
    if (!isStoreCredit) {
      const usable = new Set([...order.payments.filter((p) => toNumber(p.amount) > 0).map((p) => p.paymentMethod), 'CASH']);
      if (!usable.has(refundMethod)) {
        throw new BadRequestException(`Refund by ${refundMethod}: this sale wasn't paid that way. Pick one of: ${[...usable].join(', ')}`);
      }
    }

    // Resolved before the transaction: comparing PINs is too slow to do while holding one open.
    const approvedById = await this.ordersService.resolveApprover(organizationId, actor, dto.approverPin);

    const earlier = await this.prisma.saleReturnLine.findMany({
      where: { saleReturn: { orderId, organizationId } },
      select: { orderItemId: true, quantity: true },
    });
    const returnedBefore = new Map<string, number>();
    for (const e of earlier) returnedBefore.set(e.orderItemId, (returnedBefore.get(e.orderItemId) ?? 0) + toNumber(e.quantity));
    const refundedBeforeK = (
      await this.prisma.saleReturn.aggregate({ where: { orderId, organizationId }, _sum: { refundAmount: true } })
    )._sum.refundAmount;

    const itemsById = new Map(order.items.map((i) => [i.id, i]));
    const lines = dto.items.map((line) => {
      const item = itemsById.get(line.itemId);
      if (!item) throw new NotFoundException('One or more items were not found on this sale');
      if (item.loyaltyRewardId) throw new BadRequestException(`"${item.itemName}" is a free loyalty reward and can't be returned`);
      const left = toNumber(item.quantity) - (returnedBefore.get(item.id) ?? 0);
      if (line.quantity > left + 1e-9) {
        throw new BadRequestException(
          left <= 0 ? `"${item.itemName}" has already been returned in full` : `Only ${left} of "${item.itemName}" can still be returned`,
        );
      }
      return { item, line };
    });

    const soldTotal = order.items.reduce((s, i) => s + toNumber(i.quantity), 0);
    const returnedAfter =
      [...returnedBefore.values()].reduce((s, q) => s + q, 0) + dto.items.reduce((s, l) => s + l.quantity, 0);
    const returnsEverythingLeft = returnedAfter >= soldTotal - 1e-9;

    const refundedK = Math.round(toNumber(refundedBeforeK) * 100);
    const math = computeReturnRefund(
      {
        subtotalK: kobo(order.subtotal),
        totalK: kobo(order.total),
        deliveryFeeK: kobo(order.deliveryFee),
        vatAmountK: kobo(order.vatAmount),
        refundedK,
      },
      lines.map(({ item, line }) => ({
        lineAmountK: kobo(item.amount),
        quantitySold: toNumber(item.quantity),
        quantityReturned: line.quantity,
      })),
      returnsEverythingLeft,
    );
    if (math.totalK <= 0) throw new BadRequestException('Nothing with a price was selected');
    if (math.totalK + refundedK > kobo(order.amountPaid) + 1) {
      throw new BadRequestException('That is more than was paid for this sale');
    }
    const refundAmount = math.totalK / 100;

    return runIdempotent(this.prisma, organizationId, 'ORDER_RETURN', dto.clientRequestId, async (tx) => {
      const stockLines = lines.filter(({ item }) => item.inventoryItemId);
      const onHand = new Map(
        (
          await tx.inventoryItem.findMany({
            where: { id: { in: stockLines.map(({ item }) => item.inventoryItemId!) }, organizationId },
            select: { id: true, onHandQuantity: true },
          })
        ).map((i) => [i.id, toNumber(i.onHandQuantity)]),
      );

      let paymentId: string | null = null;
      if (!isStoreCredit) {
        const payment = await tx.payment.create({
          data: {
            organizationId,
            orderId,
            recordedById: actor.id,
            amount: -refundAmount,
            paymentMethod: refundMethod,
            paymentDate: new Date(),
            notes: `Return: ${dto.reason}`,
          },
        });
        paymentId = payment.id;
      }

      const saleReturn = await tx.saleReturn.create({
        data: {
          organizationId,
          orderId,
          customerId: order.customerId,
          createdById: actor.id,
          approvedById,
          reason: dto.reason.trim(),
          refundMethod,
          refundAmount,
          vatAmount: math.vatK / 100,
          paymentId,
          lines: {
            create: lines.map(({ item, line }, i) => ({
              orderItemId: item.id,
              inventoryItemId: item.inventoryItemId,
              itemName: item.itemName,
              quantity: line.quantity,
              refundAmount: math.perLineK[i] / 100,
              restocked: line.restock && !!item.inventoryItemId,
            })),
          },
        },
        include: { lines: true },
      });

      for (const { item, line } of stockLines) {
        const inventoryItemId = item.inventoryItemId!;
        if (!onHand.has(inventoryItemId)) continue;
        const before = onHand.get(inventoryItemId)!;
        const back = line.restock ? line.quantity : 0;
        const after = before + back;
        onHand.set(inventoryItemId, after);
        if (back > 0) {
          await tx.inventoryItem.update({ where: { id: inventoryItemId }, data: { onHandQuantity: after } });
        }
        await tx.stockMovement.create({
          data: {
            organizationId,
            inventoryItemId,
            orderId,
            type: line.restock ? 'SALE_RETURNED' : 'RETURN_WRITTEN_OFF',
            quantity: back,
            onHandBefore: before,
            onHandAfter: after,
            notes: `${line.quantity} x ${item.itemName} returned${line.restock ? '' : ' (written off)'}: ${dto.reason}`,
            createdById: actor.id,
          },
        });
      }

      if (isStoreCredit) {
        await this.walletService.credit(tx, organizationId, order.customerId!, actor.id, {
          amount: refundAmount,
          type: 'REFUND',
          orderId,
          reference: saleReturn.id,
          notes: `Return: ${dto.reason}`,
        });
      }

      return {
        id: saleReturn.id,
        refundAmount,
        refundMethod,
        createdAt: saleReturn.createdAt,
      };
    });
  }
}
