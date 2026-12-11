import { BadRequestException, Injectable, Optional, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { OrdersService } from '../orders/orders.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { PaystackService } from '../paystack/paystack.service';
import { PrismaService } from '../prisma/prisma.service';
import { PrintingService } from '../printers';
import { WhatsappService } from '../whatsapp';
import { onlineDocketHeading } from './online-ordering.rules';

// An online order stays on the desk until the till closes or voids it.
const OPEN: OrderStatus[] = ['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID'];

export const ACCEPT_ALERT_MINUTES = 5;

// Approved in Meta; each list of values must match its template's placeholders in order.
export const TEMPLATES = {
  accepted: 'online_order_confirmed_v1',
  ready: 'online_order_ready_v1',
  outForDelivery: 'online_order_out_for_delivery_v1',
  declined: 'online_order_declined_v1',
  waiting: 'online_order_waiting_v1',
} as const;

type Checkout = Prisma.OnlineOrderGetPayload<{ include: { organization: { select: { name: true; phone: true } } } }>;

const code = (orderId: string) => `#${orderId.slice(0, 8).toUpperCase()}`;
const money = (amount: Prisma.Decimal | number) => `NGN ${Number(amount).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/**
 * What staff do with a paid online order: accept it, say it's ready, turn it down, and get the
 * guest's money back to them. The guest is told on WhatsApp; a failed message never undoes the action,
 * it is reported back so staff can phone instead.
 */
@Injectable()
export class OnlineOrderDeskService implements OnModuleInit {
  private readonly logger = new Logger(OnlineOrderDeskService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly whatsapp: WhatsappService,
    private readonly paystack: PaystackService,
    private readonly printing: PrintingService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  onModuleInit(): void {
    this.paystack.onRefund((event, data) => this.handleRefundEvent(event, data));
  }

  /** Cheap enough to poll: drives the strip that tells staff something is waiting. */
  async summary(organizationId: string) {
    const [settings, waiting, inProgress, refunds] = await Promise.all([
      this.prisma.onlineOrderingSettings.findUnique({ where: { organizationId }, select: { enabled: true } }),
      this.prisma.onlineOrder.count({ where: { organizationId, status: 'PAID', acceptedAt: null, order: { status: { in: OPEN } } } }),
      this.prisma.onlineOrder.count({ where: { organizationId, status: 'PAID', acceptedAt: { not: null }, order: { status: { in: OPEN } } } }),
      this.prisma.onlineOrder.count({ where: { organizationId, status: 'NEEDS_REVIEW', refundedAt: null } }),
    ]);
    return { enabled: settings?.enabled ?? false, waiting, inProgress, refunds };
  }

  async list(organizationId: string) {
    const [active, refunds] = await Promise.all([
      this.prisma.onlineOrder.findMany({
        where: { organizationId, status: 'PAID', order: { status: { in: OPEN } } },
        orderBy: { paidAt: 'asc' },
      }),
      this.prisma.onlineOrder.findMany({
        where: { organizationId, status: 'NEEDS_REVIEW', refundedAt: null },
        orderBy: { paidAt: 'asc' },
      }),
    ]);
    const view = (c: (typeof active)[number]) => ({
      id: c.id,
      orderId: c.orderId,
      code: c.orderId ? code(c.orderId) : null,
      fulfilment: c.fulfilment,
      customerName: c.customerName,
      customerPhone: c.customerPhone,
      address: c.address,
      deliveryAreaName: c.deliveryAreaName,
      notes: c.notes,
      source: c.source,
      items: (c.items as unknown as { itemName: string; quantity: number; notes: string | null }[]).map((i) => ({
        name: i.itemName,
        quantity: i.quantity,
        notes: i.notes,
      })),
      total: Number(c.total),
      paidAmount: Number(c.paidAmount ?? c.chargeAmount),
      paidAt: c.paidAt,
      acceptedAt: c.acceptedAt,
      readyAt: c.readyAt,
      reviewReason: c.reviewReason,
      // What to search for in Paystack when refunding.
      reference: c.reference,
      refundRequestedAt: c.refundRequestedAt,
      refundError: c.refundError,
    });
    return { active: active.map(view), refunds: refunds.map(view) };
  }

  async accept(organizationId: string, id: string, userId: string) {
    const checkout = await this.find(organizationId, id);
    // Conditional so two tills tapping together send the guest one message.
    const claimed = await this.prisma.onlineOrder.updateMany({
      where: { id, organizationId, status: 'PAID', acceptedAt: null, order: { status: { in: OPEN } } },
      data: { acceptedAt: new Date(), acceptedById: userId },
    });
    if (claimed.count === 0) throw new BadRequestException('This order has already been handled');
    this.analytics?.capture(organizationId, 'online_order_accepted', { fulfilment: checkout.fulfilment, minutes_waiting: this.minutesSince(checkout.paidAt) });
    // The kitchen only hears about a paid online order once staff accept it. Not awaited: a printer
    // being down must never fail an acceptance.
    this.sendDocket(checkout).catch((err) => this.logger.warn(`Docket failed for online order ${checkout.id}: ${(err as Error).message}`));
    return this.tellGuest(checkout, TEMPLATES.accepted, [
      checkout.customerName,
      checkout.organization.name,
      code(checkout.orderId!),
      money(checkout.chargeAmount),
    ]);
  }

  private async sendDocket(checkout: Checkout) {
    if (!checkout.orderId) return;
    const kind = checkout.fulfilment === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
    const items = await this.prisma.orderItem.findMany({ where: { orderId: checkout.orderId } });
    await this.printing.dispatchDocketsForNewItems(
      checkout.organizationId,
      {
        id: checkout.orderId,
        source: `Online ${kind}`,
        heading: onlineDocketHeading(kind, checkout.customerName, checkout.deliveryAreaName, checkout.notes),
      },
      items.map((i) => ({ id: i.id, menuItemId: i.menuItemId, itemName: i.itemName, quantity: Number(i.quantity), notes: i.notes })),
    );
  }

  /** "Ready for pickup" or "out for delivery", depending on the order. */
  async markReady(organizationId: string, id: string) {
    const checkout = await this.find(organizationId, id);
    const claimed = await this.prisma.onlineOrder.updateMany({
      where: { id, organizationId, status: 'PAID', acceptedAt: { not: null }, readyAt: null, order: { status: { in: OPEN } } },
      data: { readyAt: new Date() },
    });
    if (claimed.count === 0) throw new BadRequestException('Accept the order first, or it has already been marked');
    this.analytics?.capture(organizationId, 'online_order_ready', { fulfilment: checkout.fulfilment, minutes_since_paid: this.minutesSince(checkout.paidAt) });
    const template = checkout.fulfilment === 'DELIVERY' ? TEMPLATES.outForDelivery : TEMPLATES.ready;
    return this.tellGuest(checkout, template, [
      checkout.customerName,
      code(checkout.orderId!),
      checkout.organization.name,
      this.helpLine(checkout),
    ]);
  }

  /**
   * Turns an order down. It is a void of a paid order, so it goes through the till's own void (cancel
   * ticket to the kitchen, who did it, money flagged for refund) rather than a second way round it.
   */
  async decline(organizationId: string, id: string, actor: { id: string; roles: string[] }, reason?: string) {
    const checkout = await this.find(organizationId, id);
    if (checkout.status !== 'PAID' || !checkout.orderId) throw new BadRequestException('This order has already been handled');
    const why = reason?.trim();
    await this.orders.cancel(organizationId, checkout.orderId, actor, undefined, why ? `Online order declined: ${why}` : 'Online order declined');
    await this.prisma.onlineOrder.update({ where: { id }, data: { reviewReason: why ? `Declined: ${why}` : 'Declined by the restaurant' } });
    this.analytics?.capture(organizationId, 'online_order_declined', { fulfilment: checkout.fulfilment, minutes_waiting: this.minutesSince(checkout.paidAt) });
    await this.sendRefund({ id, organizationId, reference: checkout.reference });
    return this.tellGuest(checkout, TEMPLATES.declined, [
      checkout.customerName,
      checkout.organization.name,
      code(checkout.orderId),
      money(checkout.paidAmount ?? checkout.chargeAmount),
      this.helpLine(checkout),
    ]);
  }

  /**
   * Sends back every payment that is waiting for it: a declined order, an order voided at the till,
   * or money that arrived too late or short to become an order. Failures stay on the desk.
   */
  async sendPendingRefunds(): Promise<void> {
    const waiting = await this.prisma.onlineOrder.findMany({
      where: { status: 'NEEDS_REVIEW', refundedAt: null, refundRequestedAt: null },
      select: { id: true, organizationId: true, reference: true },
      take: 20,
    });
    for (const checkout of waiting) await this.sendRefund(checkout);
  }

  private async sendRefund({ id, organizationId, reference }: { id: string; organizationId: string; reference: string }) {
    // Claimed first, so the decline and the sweep can't both ask for the money.
    const claimed = await this.prisma.onlineOrder.updateMany({
      where: { id, status: 'NEEDS_REVIEW', refundedAt: null, refundRequestedAt: null },
      data: { refundRequestedAt: new Date() },
    });
    if (claimed.count === 0) return;

    try {
      await this.paystack.createRefund(reference);
      this.analytics?.capture(organizationId, 'online_refund_requested');
    } catch (error) {
      // A refusal from Paystack says why; anything else may or may not have reached them. Neither is
      // retried: asking twice for money is worse than a person checking.
      const why =
        error instanceof BadRequestException
          ? error.message
          : "Couldn't confirm with Paystack. Check there before refunding by hand";
      this.logger.error(`Refund for online order ${id} failed: ${(error as Error).message}`);
      await this.prisma.onlineOrder.update({ where: { id }, data: { refundError: why } });
      this.analytics?.capture(organizationId, 'online_refund_failed', { reason: why });
    }
  }

  /** What Paystack says happened. Covers refunds made from its dashboard too. */
  async handleRefundEvent(event: string, data: Record<string, unknown>): Promise<void> {
    // The payload has carried the payment's reference both flat and nested.
    const reference = (data.transaction_reference ?? (data.transaction as { reference?: string } | undefined)?.reference) as
      | string
      | undefined;
    if (!reference) {
      this.logger.warn(`Paystack ${event} without a transaction reference`);
      return;
    }
    const checkout = await this.prisma.onlineOrder.findUnique({ where: { reference } });
    // Not an online order, already dealt with, or an order that is still going ahead.
    if (!checkout || checkout.status !== 'NEEDS_REVIEW' || checkout.refundedAt) return;

    if (event === 'refund.processed') {
      const owed = Math.round(Number(checkout.paidAmount ?? checkout.chargeAmount) * 100);
      if (data.amount !== undefined && Number(data.amount) < owed) {
        await this.prisma.onlineOrder.update({
          where: { id: checkout.id },
          data: { refundError: 'Only part of the money was refunded. Check Paystack' },
        });
        return;
      }
      if (await this.settleRefund(checkout.organizationId, checkout.id, null)) {
        this.analytics?.capture(checkout.organizationId, 'online_order_refunded', { automatic: true });
      }
      return;
    }

    const refundError =
      event === 'refund.failed'
        ? 'Paystack could not complete the refund'
        : event === 'refund.needs-attention'
          ? "Paystack needs the guest's bank details to finish this refund"
          : null; // pending or processing: under way, including a retry made in the dashboard
    await this.prisma.onlineOrder.update({
      where: { id: checkout.id },
      data: { refundError, refundRequestedAt: checkout.refundRequestedAt ?? new Date() },
    });
  }

  /** For a refund made some other way, or one Paystack never confirmed. */
  async markRefunded(organizationId: string, id: string, userId: string) {
    if (!(await this.settleRefund(organizationId, id, userId))) throw new BadRequestException('Nothing to refund on this order');
    this.analytics?.capture(organizationId, 'online_order_refunded', { automatic: false });
    return { success: true };
  }

  /**
   * Records that the money was given back and takes the payment out of the restaurant's takings.
   * The online order keeps what was paid, who and when. False if there was nothing to record.
   */
  private settleRefund(organizationId: string, id: string, userId: string | null): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const done = await tx.onlineOrder.updateMany({
        where: { id, organizationId, status: 'NEEDS_REVIEW', refundedAt: null },
        data: { refundedAt: new Date(), refundedById: userId, refundError: null },
      });
      if (done.count === 0) return false;

      // A held payment (late, wrong amount) never made an order, so there is nothing to remove.
      const { reference, orderId } = await tx.onlineOrder.findUniqueOrThrow({ where: { id } });
      if (!orderId) return true;
      const removed = await tx.payment.deleteMany({
        where: { organizationId, orderId, paystackReference: reference, order: { status: 'CANCELLED' } },
      });
      if (removed.count > 0) await tx.order.update({ where: { id: orderId }, data: { amountPaid: 0 } });
      return true;
    });
  }

  /** Nudges a manager, once, about a paid order nobody has accepted. */
  async alertUnaccepted(now = new Date()): Promise<number> {
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const late = await this.prisma.onlineOrder.findMany({
      where: {
        status: 'PAID',
        acceptedAt: null,
        managerAlertedAt: null,
        // Nothing older than a few hours: an alert about yesterday helps nobody.
        paidAt: { lte: ago(ACCEPT_ALERT_MINUTES), gte: ago(3 * 60) },
        order: { status: { in: OPEN } },
      },
      include: {
        organization: { select: { name: true, ownerWhatsappPhone: true, onlineOrderingSettings: { select: { alertPhone: true } } } },
      },
      take: 50,
    });

    let sent = 0;
    for (const checkout of late) {
      const { alertPhone } = checkout.organization.onlineOrderingSettings ?? {};
      // The owner field may list several numbers, separated by commas.
      const numbers = (alertPhone || checkout.organization.ownerWhatsappPhone || '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
      const claimed = await this.prisma.onlineOrder.updateMany({
        where: { id: checkout.id, managerAlertedAt: null, acceptedAt: null },
        data: { managerAlertedAt: now },
      });
      if (claimed.count === 0) continue;
      const waited = Math.floor((now.getTime() - checkout.paidAt!.getTime()) / 60_000);
      this.analytics?.capture(checkout.organizationId, 'online_order_late_alert', { minutes_waiting: waited, numbers: numbers.length });
      for (const to of numbers) {
        try {
          await this.whatsapp.sendCustomerTemplate({
            organizationId: checkout.organizationId,
            toPhone: to,
            templateName: TEMPLATES.waiting,
            bodyValues: [code(checkout.orderId!), checkout.organization.name, String(waited)],
          });
          sent++;
        } catch (error) {
          // One bad number must not stop the others.
          this.logger.warn(`Waiting-order alert failed for online order ${checkout.id}: ${(error as Error).message}`);
        }
      }
    }
    return sent;
  }

  private minutesSince(at: Date | null | undefined) {
    return at ? Math.round((Date.now() - at.getTime()) / 60_000) : undefined;
  }

  private async find(organizationId: string, id: string): Promise<Checkout> {
    const checkout = await this.prisma.onlineOrder.findFirst({
      where: { id, organizationId },
      include: { organization: { select: { name: true, phone: true } } },
    });
    if (!checkout) throw new NotFoundException('Online order not found');
    return checkout;
  }

  // Meta rejects an empty value.
  private helpLine(checkout: Checkout) {
    return checkout.organization.phone?.trim() || 'the restaurant';
  }

  private async tellGuest(checkout: Checkout, templateName: string, bodyValues: string[]) {
    try {
      await this.whatsapp.sendCustomerTemplate({
        organizationId: checkout.organizationId,
        toPhone: checkout.customerPhone,
        templateName,
        bodyValues,
      });
      return { notified: true };
    } catch (error) {
      this.logger.warn(`"${templateName}" failed for online order ${checkout.id}: ${(error as Error).message}`);
      return { notified: false };
    }
  }
}
