import { BadRequestException, ConflictException, Injectable, Optional, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { normalisePhone, PHONE_REJECTION_MESSAGES, phoneDigitVariants } from '../../common/phone';
import { computeOrderCharges } from '../orders/order-charges';
import { OnlineOrderPayment, PaystackService } from '../paystack/paystack.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp';
import { CheckoutDto, UpdateOnlineOrderingSettingsDto } from './online-ordering.dto';
import {
  cleanText,
  isOpenAt,
  packQuantities,
  PAYMENT_WINDOW_MINUTES,
  paymentProblem,
  isShownOnline,
  nairaText,
  orderCode,
  staffAlertNumbers,
} from './online-ordering.rules';

interface CheckoutLine {
  menuItemId: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  notes: string | null;
  /** A takeout pack added by us, not chosen by the guest. */
  isPack?: boolean;
}

// Must be approved in Meta under this name; values: order code, restaurant, pickup or delivery, total.
export const NEW_ORDER_TEMPLATE = 'online_order_new_v1';

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Guest checkout and payment confirmation. A checkout is an OnlineOrder row; the real Order, which
 * is what the kitchen and the reports see, is created only when Paystack confirms the money.
 */
@Injectable()
export class OnlineOrderingService implements OnModuleInit {
  private readonly logger = new Logger(OnlineOrderingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paystack: PaystackService,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional() private readonly whatsapp?: WhatsappService,
  ) {}

  onModuleInit(): void {
    this.paystack.onOnlineOrderPayment((reference, payment) => this.confirmPayment(reference, payment));
  }

  /** The settings screen needs the slug too, to show the restaurant its ordering link. */
  async getSettings(organizationId: string) {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { slug: true, serviceChargeEnabled: true, paystackSubaccountCode: true, onlineOrderingSettings: true },
    });
    return {
      slug: org.slug,
      paystackReady: !!org.paystackSubaccountCode,
      serviceChargeAvailable: org.serviceChargeEnabled,
      settings: org.onlineOrderingSettings,
    };
  }

  /** What a guest sees: only what can actually be ordered, at the prices checkout will charge. */
  async getMenu(slug: string, now = new Date()) {
    const org = await this.openOrganization(slug);
    const settings = org.onlineOrderingSettings!;
    // Packs are added for the guest at checkout, so they are not sold on their own.
    const packRows = await this.prisma.menuItem.findMany({
      where: { organizationId: org.id, takeoutPackId: { not: null } },
      select: { takeoutPackId: true },
      distinct: ['takeoutPackId'],
    });
    const packIds = packRows.map((r) => r.takeoutPackId!);
    const dishes = await this.prisma.menuItem.findMany({
      where: { organizationId: org.id, isAvailable: true, price: { gt: 0 }, id: { notIn: packIds } },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        imageUrl: true,
        takeoutPackId: true,
        categories: { select: { category: { select: { id: true, name: true, sortOrder: true, isActive: true, showOnline: true } } } },
      },
    });

    // What each dish's pack costs, so the guest sees the price on the dish. A pack that is switched
    // off or unpriced is not charged at checkout either, so it shows nothing here.
    const packs = packIds.length
      ? await this.prisma.menuItem.findMany({
          where: { organizationId: org.id, id: { in: packIds }, isAvailable: true, price: { gt: 0 } },
          select: { id: true, price: true },
        })
      : [];
    const packPrice = new Map(packs.map((p) => [p.id, Number(p.price)]));

    const groups = new Map<string, { id: string; name: string; sortOrder: number; items: unknown[] }>();
    for (const { categories, price, takeoutPackId, ...dish } of dishes) {
      if (!isShownOnline(categories)) continue;
      const category = categories
        .map((c) => c.category)
        .filter((c) => c.isActive && c.showOnline)
        .sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? { id: 'other', name: 'Other', sortOrder: Number.MAX_SAFE_INTEGER };
      const group = groups.get(category.id) ?? { id: category.id, name: category.name, sortOrder: category.sortOrder, items: [] };
      const pack = takeoutPackId ? (packPrice.get(takeoutPackId) ?? null) : null;
      group.items.push({ ...dish, price: Number(price), packPrice: pack });
      groups.set(category.id, group);
    }

    const areas = settings.deliveryEnabled ? await this.deliveryAreas(org.id) : [];

    return {
      restaurant: { name: org.name, logo: org.logo, phone: org.phone, address: org.address },
      open: isOpenAt(now, settings.opensAt, settings.closesAt, org.timezone),
      opensAt: settings.opensAt,
      closesAt: settings.closesAt,
      pickupEnabled: settings.pickupEnabled,
      deliveryEnabled: settings.deliveryEnabled,
      // With areas set up the fee depends on the one picked; this is for restaurants with one price.
      deliveryFee: Number(settings.deliveryFee),
      deliveryAreas: areas,
      categories: [...groups.values()]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map(({ id, name, items }) => ({ id, name, items })),
    };
  }

  private async deliveryAreas(organizationId: string) {
    const areas = await this.prisma.deliveryArea.findMany({ where: { organizationId }, orderBy: { name: 'asc' } });
    return areas.map((a) => ({ id: a.id, name: a.name, price: Number(a.price) }));
  }

  async updateSettings(organizationId: string, userId: string, dto: UpdateOnlineOrderingSettingsDto) {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { posMode: true, paystackSubaccountCode: true, phoneCountry: true },
    });
    if (dto.enabled) {
      if (org.posMode !== 'RESTAURANT') throw new BadRequestException('Online ordering is for restaurants');
      if (!org.paystackSubaccountCode) throw new BadRequestException('Set up Paystack before switching on online ordering');
    }
    const { alertPhone, ...rest } = dto;
    let phone: string | null | undefined;
    if (alertPhone !== undefined) {
      phone = null;
      if (alertPhone.trim()) {
        const parsed = normalisePhone(alertPhone, org.phoneCountry, []);
        if (!parsed.ok) throw new BadRequestException(PHONE_REJECTION_MESSAGES[parsed.reason]);
        phone = parsed.e164;
      }
    }
    const data = { ...rest, actorUserId: userId, alertPhone: phone };
    return this.prisma.onlineOrderingSettings.upsert({
      where: { organizationId },
      create: { organizationId, ...data },
      update: data,
    });
  }

  async checkout(slug: string, dto: CheckoutDto, now = new Date()) {
    const org = await this.openOrganization(slug);
    const settings = org.onlineOrderingSettings!;

    const repeat = { organizationId_clientRequestId: { organizationId: org.id, clientRequestId: dto.clientRequestId } };
    const existing = await this.prisma.onlineOrder.findUnique({ where: repeat });
    if (existing) return this.replay(existing, now);

    if (!isOpenAt(now, settings.opensAt, settings.closesAt, org.timezone)) {
      throw new BadRequestException(`Online orders are taken from ${settings.opensAt} to ${settings.closesAt}`);
    }
    const delivery = dto.fulfilment === 'DELIVERY';
    if (delivery ? !settings.deliveryEnabled : !settings.pickupEnabled) {
      throw new BadRequestException(`${delivery ? 'Delivery' : 'Pickup'} is not available`);
    }
    const address = cleanText(dto.address);
    if (delivery && address.length < 5) throw new BadRequestException('Enter a delivery address');
    const areas = delivery ? await this.deliveryAreas(org.id) : [];
    const area = areas.find((a) => a.id === dto.deliveryAreaId);
    if (areas.length > 0 && !area) throw new BadRequestException('Choose your delivery area');
    const name = cleanText(dto.name);
    if (name.length < 2) throw new BadRequestException('Enter your name');
    const phone = normalisePhone(dto.phone, org.phoneCountry, org.phoneBlocklist);
    if (!phone.ok) throw new BadRequestException(PHONE_REJECTION_MESSAGES[phone.reason]);

    const dishLines = await this.priceLines(org.id, dto.items);
    const lines = [...dishLines, ...(await this.packLines(org.id, dishLines))];
    const subtotal = round(lines.reduce((sum, l) => sum + l.amount, 0));
    const vatApplied = org.vatEnabled;
    const entertainmentTaxApplied = org.entertainmentTaxEnabled;
    const serviceChargeApplied = org.serviceChargeEnabled && settings.applyServiceCharge;
    const charges = computeOrderCharges(subtotal, org, vatApplied, entertainmentTaxApplied, serviceChargeApplied);
    const deliveryFee = area ? area.price : delivery ? Number(settings.deliveryFee) : 0;
    const total = round(subtotal + charges.taxAmount + charges.serviceChargeAmount + deliveryFee);
    const chargeAmount = this.paystack.calculateGrossAmount(total);

    let checkout;
    try {
      checkout = await this.prisma.onlineOrder.create({
        data: {
          organizationId: org.id,
          reference: `ONL-${randomBytes(16).toString('hex')}`,
          clientRequestId: dto.clientRequestId,
          fulfilment: dto.fulfilment,
          customerName: name,
          customerPhone: phone.e164,
          address: delivery ? address : null,
          notes: cleanText(dto.notes) || null,
          source: dto.source,
          items: lines as unknown as Prisma.InputJsonValue,
          subtotal,
          vatAmount: charges.vatAmount,
          entertainmentTaxAmount: charges.entertainmentTaxAmount,
          serviceChargeAmount: charges.serviceChargeAmount,
          vatApplied,
          entertainmentTaxApplied,
          serviceChargeApplied,
          deliveryFee,
          deliveryAreaName: area?.name,
          total,
          chargeAmount,
          expiresAt: new Date(now.getTime() + PAYMENT_WINDOW_MINUTES * 60_000),
        },
      });
    } catch (error) {
      // Two taps racing: the unique key lets only one in.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This order is already being placed');
      }
      throw error;
    }

    let paymentUrl: string;
    try {
      ({ paymentUrl } = await this.paystack.initializeOnlineOrderCheckout({
        organizationId: org.id,
        subaccountCode: org.paystackSubaccountCode!,
        reference: checkout.reference,
        // Paystack insists on an email; most guests only give a phone number.
        email: dto.email ?? `${phone.e164.replace(/\D/g, '')}@guest.tarione.com`,
        amount: chargeAmount,
      }));
    } catch (error) {
      await this.prisma.onlineOrder.update({ where: { id: checkout.id }, data: { status: 'EXPIRED' } });
      throw error;
    }
    const saved = await this.prisma.onlineOrder.update({ where: { id: checkout.id }, data: { paymentUrl } });
    this.analytics?.capture(org.id, 'online_checkout_started', {
      fulfilment: dto.fulfilment,
      traffic_source: dto.source,
      total,
      delivery_fee: deliveryFee,
      delivery_area: area?.name,
      item_count: lines.reduce((n, l) => n + l.quantity, 0),
    });
    return this.toCheckoutResponse(saved);
  }

  /** What the guest's browser may know about their own order. */
  async getStatus(reference: string) {
    const checkout = await this.prisma.onlineOrder.findUnique({
      where: { reference },
      include: { organization: { select: { name: true, phone: true, slug: true } } },
    });
    if (!checkout) throw new NotFoundException('Order not found');
    return {
      status: checkout.status,
      fulfilment: checkout.fulfilment,
      total: Number(checkout.total),
      amountCharged: Number(checkout.chargeAmount),
      restaurant: checkout.organization.name,
      restaurantPhone: checkout.organization.phone,
      slug: checkout.organization.slug,
      // The same short code staff see on the till.
      orderCode: checkout.orderId ? `#${checkout.orderId.slice(0, 8).toUpperCase()}` : null,
    };
  }

  /**
   * Turns a confirmed payment into a kitchen order. Safe to call any number of times for one
   * reference (webhook, guest returning, sweep): only the call that claims the checkout acts.
   */
  async confirmPayment(reference: string, payment: OnlineOrderPayment, now = new Date()) {
    const checkout = await this.prisma.onlineOrder.findUnique({ where: { reference } });
    if (!checkout) {
      this.logger.error(`Online order payment for unknown reference ${reference}`);
      return { success: false, reason: 'Online order not found' };
    }
    if (checkout.status === 'PAID' || checkout.status === 'NEEDS_REVIEW') return { success: true, alreadyProcessed: true };

    const claim = { id: checkout.id, status: { in: ['AWAITING_PAYMENT' as const, 'EXPIRED' as const] } };
    const paidAt = new Date(payment.paid_at);
    const paidAmount = payment.amount / 100;

    const problem = paymentProblem({ chargeAmount: Number(checkout.chargeAmount), expiresAt: checkout.expiresAt }, payment, now);
    if (problem) {
      const held = await this.prisma.onlineOrder.updateMany({
        where: claim,
        data: { status: 'NEEDS_REVIEW', reviewReason: problem, paidAt, paidAmount },
      });
      if (held.count > 0) {
        this.logger.error(`Online order ${checkout.id} needs review: ${problem}`);
        this.analytics?.capture(checkout.organizationId, 'online_payment_held', { reason: problem, amount: paidAmount });
      }
      return { success: true, alreadyProcessed: held.count === 0 };
    }

    const lines = checkout.items as unknown as CheckoutLine[];
    const created = await this.prisma.$transaction(
      async (tx) => {
        // The row lock taken here makes a concurrent confirmation wait, then match nothing.
        const claimed = await tx.onlineOrder.updateMany({ where: claim, data: { status: 'PAID', paidAt, paidAmount } });
        if (claimed.count === 0) return null;

        const organization = await tx.organization.findUniqueOrThrow({
          where: { id: checkout.organizationId },
          select: { platformFeePercent: true },
        });
        const order = await tx.order.create({
          data: {
            organizationId: checkout.organizationId,
            customerId: await this.findOrCreateCustomer(tx, checkout.organizationId, checkout.customerName, checkout.customerPhone),
            createdById: await this.recordingUserId(tx, checkout.organizationId),
            source: checkout.fulfilment === 'DELIVERY' ? 'Online Delivery' : 'Online Pickup',
            notes: [checkout.customerName, checkout.customerPhone, checkout.deliveryAreaName, checkout.address, checkout.notes].filter(Boolean).join(' · '),
            subtotal: checkout.subtotal,
            taxAmount: Number(checkout.vatAmount) + Number(checkout.entertainmentTaxAmount),
            vatAmount: checkout.vatAmount,
            entertainmentTaxAmount: checkout.entertainmentTaxAmount,
            serviceChargeAmount: checkout.serviceChargeAmount,
            vatApplied: checkout.vatApplied,
            entertainmentTaxApplied: checkout.entertainmentTaxApplied,
            serviceChargeApplied: checkout.serviceChargeApplied,
            deliveryFee: checkout.deliveryFee,
            deliveryAreaName: checkout.deliveryAreaName,
            total: checkout.total,
            amountPaid: checkout.total,
          },
        });

        // A dish deleted since checkout keeps its name on the order but loses the link.
        const stillThere = new Set(
          (await tx.menuItem.findMany({ where: { id: { in: lines.map((l) => l.menuItemId) } }, select: { id: true } })).map((m) => m.id),
        );
        await tx.orderItem.createMany({
          data: lines.map(({ isPack: _isPack, ...l }) => ({ ...l, menuItemId: stillThere.has(l.menuItemId) ? l.menuItemId : null, orderId: order.id })),
        });

        const fees = payment.fees / 100;
        const platformFees = paidAmount * (Number(organization.platformFeePercent) / 100);
        await tx.payment.create({
          data: {
            organizationId: checkout.organizationId,
            orderId: order.id,
            // The order's value; the processing fee the guest paid on top shows in netAmount.
            amount: checkout.total,
            paymentMethod: 'PAYSTACK',
            paymentDate: paidAt,
            paystackReference: reference,
            paystackFees: fees,
            platformFees,
            netAmount: paidAmount - fees - platformFees,
            isAutoRecorded: true,
          },
        });
        await tx.onlineOrder.update({ where: { id: checkout.id }, data: { orderId: order.id } });
        return { orderId: order.id, items: await tx.orderItem.findMany({ where: { orderId: order.id } }) };
      },
      { timeout: 15_000, maxWait: 5_000 },
    );
    if (!created) return { success: true, alreadyProcessed: true };

    this.logger.log(`Online order ${checkout.id} paid, kitchen order ${created.orderId} created`);
    this.analytics?.capture(checkout.organizationId, 'online_order_paid', {
      fulfilment: checkout.fulfilment,
      traffic_source: checkout.source,
      total: Number(checkout.total),
      delivery_fee: Number(checkout.deliveryFee),
      delivery_area: checkout.deliveryAreaName,
    });
    // Not awaited: WhatsApp being slow or down must not hold up the payment confirmation.
    this.tellStaff(checkout, created.orderId).catch((err) =>
      this.logger.warn(`New-order alert failed for online order ${checkout.id}: ${(err as Error).message}`),
    );
    // No docket yet: the kitchen is told when staff accept the order (OnlineOrderDeskService.accept).
    return { success: true };
  }

  private async tellStaff(
    checkout: { id: string; organizationId: string; fulfilment: string; total: unknown },
    orderId: string,
  ) {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: checkout.organizationId },
      select: { name: true, ownerWhatsappPhone: true, onlineOrderingSettings: { select: { alertPhone: true } } },
    });
    for (const toPhone of staffAlertNumbers(org.onlineOrderingSettings?.alertPhone, org.ownerWhatsappPhone)) {
      try {
        await this.whatsapp?.sendCustomerTemplate({
          organizationId: checkout.organizationId,
          toPhone,
          templateName: NEW_ORDER_TEMPLATE,
          bodyValues: [orderCode(orderId), org.name, checkout.fulfilment === 'DELIVERY' ? 'delivery' : 'pickup', nairaText(checkout.total)],
        });
      } catch (error) {
        // One bad number must not stop the others.
        this.logger.warn(`New-order alert failed for online order ${checkout.id}: ${(error as Error).message}`);
      }
    }
  }

  /**
   * Safety net for a webhook that never arrives, and the thing that expires unpaid checkouts. Asks
   * Paystack every few minutes while a payment could still be on time, then hourly for three days so
   * a late bank transfer is still noticed.
   */
  async sweep(now = new Date()): Promise<{ checked: number; recovered: number }> {
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const notCheckedSince = (minutes: number) => [{ lastCheckedAt: null }, { lastCheckedAt: { lte: ago(minutes) } }];
    const due = await this.prisma.onlineOrder.findMany({
      where: {
        status: { in: ['AWAITING_PAYMENT', 'EXPIRED'] },
        createdAt: { gte: ago(3 * 24 * 60), lte: ago(2) },
        OR: [
          { expiresAt: { gte: ago(15) }, OR: notCheckedSince(3) },
          { expiresAt: { lt: ago(15) }, OR: notCheckedSince(60) },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, reference: true, expiresAt: true },
    });

    let recovered = 0;
    for (const checkout of due) {
      try {
        await this.prisma.onlineOrder.update({ where: { id: checkout.id }, data: { lastCheckedAt: now } });
        const transaction = await this.paystack.getTransaction(checkout.reference);
        if (transaction?.status === 'success') {
          const result = await this.confirmPayment(checkout.reference, transaction, now);
          if (result.success && !result.alreadyProcessed) recovered++;
        } else if (checkout.expiresAt < now) {
          await this.prisma.onlineOrder.updateMany({ where: { id: checkout.id, status: 'AWAITING_PAYMENT' }, data: { status: 'EXPIRED' } });
        }
      } catch (error) {
        this.logger.error(`Online order sweep failed for ${checkout.id}: ${(error as Error).message}`);
      }
    }
    return { checked: due.length, recovered };
  }

  private async openOrganization(slug: string) {
    const org = await this.prisma.organization.findUnique({ where: { slug }, include: { onlineOrderingSettings: true } });
    if (!org || !org.onlineOrderingSettings?.enabled || org.posMode !== 'RESTAURANT' || !org.paystackSubaccountCode) {
      throw new NotFoundException('This restaurant is not taking online orders');
    }
    return org;
  }

  private replay(checkout: Prisma.OnlineOrderGetPayload<object>, now: Date) {
    if (checkout.status !== 'AWAITING_PAYMENT' || !checkout.paymentUrl || checkout.expiresAt < now) {
      throw new ConflictException('This checkout can no longer be used. Start the order again.');
    }
    return this.toCheckoutResponse(checkout);
  }

  private toCheckoutResponse(c: Prisma.OnlineOrderGetPayload<object>) {
    return {
      reference: c.reference,
      paymentUrl: c.paymentUrl,
      subtotal: Number(c.subtotal),
      packsAmount: round(((c.items as unknown as CheckoutLine[]) ?? []).filter((l) => l.isPack).reduce((sum, l) => sum + l.amount, 0)),
      vatAmount: Number(c.vatAmount),
      entertainmentTaxAmount: Number(c.entertainmentTaxAmount),
      serviceChargeAmount: Number(c.serviceChargeAmount),
      deliveryFee: Number(c.deliveryFee),
      total: Number(c.total),
      processingFee: round(Number(c.chargeAmount) - Number(c.total)),
      amountToPay: Number(c.chargeAmount),
      expiresAt: c.expiresAt,
    };
  }

  /**
   * Takeout packs are ordinary menu items ("Takeout Mid Pack"), added here, one per portion, so they
   * are taxed, reported and printed like any other line. An unavailable or unpriced pack is skipped
   * rather than blocking the order.
   */
  private async packLines(organizationId: string, dishLines: CheckoutLine[]): Promise<CheckoutLine[]> {
    const [dishes, linked] = await Promise.all([
      this.prisma.menuItem.findMany({
        where: { organizationId, id: { in: dishLines.map((l) => l.menuItemId) } },
        select: { id: true, takeoutPackId: true },
      }),
      this.prisma.menuItem.findMany({
        where: { organizationId, takeoutPackId: { not: null } },
        select: { takeoutPackId: true },
        distinct: ['takeoutPackId'],
      }),
    ]);
    const packIds = new Set<string>(linked.map((l) => l.takeoutPackId!));
    const needed = packQuantities(dishLines, new Map(dishes.map((d) => [d.id, d])), packIds);
    if (needed.size === 0) return [];
    const packs = await this.prisma.menuItem.findMany({ where: { organizationId, id: { in: [...needed.keys()] } } });
    return packs
      .filter((p) => p.isAvailable && Number(p.price) > 0)
      .map((p) => {
        const quantity = needed.get(p.id)!;
        const unitPrice = Number(p.price);
        return { menuItemId: p.id, itemName: p.name, quantity, unitPrice, amount: round(unitPrice * quantity), notes: null, isPack: true };
      });
  }

  // Prices always come from the menu, never from the guest's browser.
  private async priceLines(organizationId: string, items: CheckoutDto['items']): Promise<CheckoutLine[]> {
    const menu = await this.prisma.menuItem.findMany({
      where: { organizationId, id: { in: items.map((i) => i.menuItemId) } },
      include: { categories: { select: { category: { select: { isActive: true, showOnline: true } } } } },
    });
    const byId = new Map(menu.map((m) => [m.id, m]));
    return items.map((item) => {
      const dish = byId.get(item.menuItemId);
      if (!dish) throw new BadRequestException('An item is no longer on the menu');
      // ₦0 items are internal (e.g. partner-covered meals) and are never sold online.
      if (!dish.isAvailable || Number(dish.price) <= 0 || !isShownOnline(dish.categories)) throw new BadRequestException(`"${dish.name}" is currently unavailable`);
      const unitPrice = Number(dish.price);
      return {
        menuItemId: dish.id,
        itemName: dish.name,
        quantity: item.quantity,
        unitPrice,
        amount: round(unitPrice * item.quantity),
        notes: cleanText(item.notes) || null,
      };
    });
  }

  // Matched on digits because older customers were saved as free text. No marketing consent is set.
  private async findOrCreateCustomer(tx: Prisma.TransactionClient, organizationId: string, name: string, phone: string): Promise<string> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM customers
      WHERE organization_id = ${organizationId} AND is_active = true AND phone IS NOT NULL
        AND regexp_replace(phone, '[^0-9]', '', 'g') = ANY(${phoneDigitVariants(phone)}::text[])
      ORDER BY created_at DESC
      LIMIT 1`;
    if (rows[0]) return rows[0].id;
    const customer = await tx.customer.create({ data: { organizationId, name, phone } });
    return customer.id;
  }

  private async recordingUserId(tx: Prisma.TransactionClient, organizationId: string): Promise<string> {
    const settings = await tx.onlineOrderingSettings.findUnique({ where: { organizationId } });
    const user =
      (settings && (await tx.user.findFirst({ where: { id: settings.actorUserId, organizationId }, select: { id: true } }))) ||
      (await tx.user.findFirst({ where: { organizationId, roles: { has: 'SUPER_ADMIN' } }, select: { id: true } }));
    if (!user) throw new Error(`No user to record online orders under for organization ${organizationId}`);
    return user.id;
  }
}
