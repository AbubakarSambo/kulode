import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, OrderStatus, PhoneCreditSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto, UpdateCustomerDto, UpdateCustomerCreditDto, CustomerFilterDto, BulkConsentScope } from './dto';
import { randomUUID } from 'crypto';
import { normalisePhone } from '../../common';
import { paginate } from '../../common';
import { PhoneCaptureService } from './phone-capture.service';

// Sunday-start weekday order, matching the convention used elsewhere in this app (see
// pos-dashboard.service.ts) — Postgres EXTRACT(DOW ...) returns 0=Sunday..6=Saturday.
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private phoneCapture: PhoneCaptureService,
  ) {}

  async findAll(organizationId: string, filter: CustomerFilterDto) {
    const { page = 1, limit = 20, search, balance } = filter;
    const skip = (page - 1) * limit;

    const where: any = { organizationId, isActive: true };

    // Customers added from transfers aren't offered at the till until they have a phone number.
    if (filter.includeUnconfirmed !== 'true') {
      where.AND = [{ OR: [{ autoAddedAt: null }, { phone: { not: null } }] }];
    }

    if (balance === 'owing') {
      where.walletBalance = { lt: 0 };
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [customers, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        skip,
        take: limit,
        // Debtors list reads most-owed first; id breaks ties so paging stays stable
        orderBy: balance === 'owing' ? [{ walletBalance: 'asc' }, { id: 'asc' }] : { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          isActive: true,
          // The till and the customers list need to know who is already a loyalty member.
          isMember: true,
          autoAddedAt: true,
          walletBalance: true,
          creditLimit: true,
          createdAt: true,
          _count: { select: { orders: true } },
        },
      }),
      this.prisma.customer.count({ where }),
    ]);

    return paginate(customers, total, page, limit);
  }

  /**
   * Org-wide wallet debt at a glance: how many active customers have a negative balance, what they
   * owe in total, and how many are past their credit limit. Over-limit can happen even though
   * debits are capped at the limit — an admin can lower a limit, or adjust a balance, afterwards.
   * Raw SQL because Prisma can't compare two columns (balance vs limit) in a where clause.
   */
  async getWalletSummary(organizationId: string) {
    const [row] = await this.prisma.$queryRaw<{ owing_count: bigint; total_owed: Prisma.Decimal | null; over_limit_count: bigint }[]>`
      SELECT
        COUNT(*) FILTER (WHERE wallet_balance < 0) AS owing_count,
        -SUM(wallet_balance) FILTER (WHERE wallet_balance < 0) AS total_owed,
        COUNT(*) FILTER (WHERE wallet_balance < 0 AND -wallet_balance > credit_limit) AS over_limit_count
      FROM customers
      WHERE organization_id = ${organizationId} AND is_active = true
    `;

    return {
      owingCount: Number(row?.owing_count ?? 0),
      totalOwed: Number(row?.total_owed ?? 0),
      overLimitCount: Number(row?.over_limit_count ?? 0),
    };
  }

  async findOne(id: string, organizationId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
      include: {
        orders: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            status: true,
            total: true,
            source: true,
            createdAt: true,
            closedAt: true,
          },
        },
        creditChanges: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: {
            id: true,
            previousLimit: true,
            newLimit: true,
            createdAt: true,
            changedBy: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return customer;
  }

  async getStats(id: string, organizationId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
      select: { id: true, walletBalance: true, createdAt: true },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // Scoped the same way pos-dashboard.service.ts scopes its org-wide equivalents: closed
    // orders only, keyed off closedAt — a customer's "lifetime" stats shouldn't include an
    // order that's still open or was cancelled.
    const closedOrderFilter = {
      organizationId,
      customerId: id,
      status: { in: [OrderStatus.CLOSED_PAID, OrderStatus.CLOSED_UNPAID] },
    };

    const [sales, orderAgg, lastOrder, bySource, topMeals, topDrinks, topProducts, byWeekday] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { organizationId, orderId: { not: null }, order: closedOrderFilter },
        _sum: { amount: true },
      }),
      this.prisma.order.aggregate({
        where: closedOrderFilter,
        _count: true,
      }),
      this.prisma.order.findFirst({
        where: closedOrderFilter,
        orderBy: { closedAt: 'desc' },
        select: { closedAt: true },
      }),
      this.prisma.order.groupBy({
        by: ['source'],
        where: closedOrderFilter,
        _sum: { total: true },
        _count: true,
        orderBy: { _sum: { total: 'desc' } },
      }),
      this.prisma.$queryRaw<{ id: string; name: string; quantity: number; revenue: number; orders: number }[]>`
        SELECT
          oi.menu_item_id as id,
          mi.name as name,
          SUM(oi.quantity)::numeric as quantity,
          SUM(oi.amount)::numeric as revenue,
          COUNT(DISTINCT oi.order_id)::integer as orders
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        JOIN menu_items mi ON oi.menu_item_id = mi.id
        WHERE o.organization_id = ${organizationId}
          AND o.customer_id = ${id}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND EXISTS (
            SELECT 1 FROM menu_item_categories mic
            JOIN menu_categories mc ON mc.id = mic.category_id
            WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'FOOD'
          )
        GROUP BY oi.menu_item_id, mi.name
        ORDER BY revenue DESC
        LIMIT 5
      `,
      this.prisma.$queryRaw<{ id: string; name: string; quantity: number; revenue: number; orders: number }[]>`
        SELECT
          oi.menu_item_id as id,
          mi.name as name,
          SUM(oi.quantity)::numeric as quantity,
          SUM(oi.amount)::numeric as revenue,
          COUNT(DISTINCT oi.order_id)::integer as orders
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        JOIN menu_items mi ON oi.menu_item_id = mi.id
        WHERE o.organization_id = ${organizationId}
          AND o.customer_id = ${id}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND EXISTS (
            SELECT 1 FROM menu_item_categories mic
            JOIN menu_categories mc ON mc.id = mic.category_id
            WHERE mic.menu_item_id = oi.menu_item_id AND mc.kind = 'DRINK'
          )
        GROUP BY oi.menu_item_id, mi.name
        ORDER BY revenue DESC
        LIMIT 5
      `,
      // Retail orgs sell InventoryItems directly (no MenuItem layer), so a retail customer's
      // "top items" come from order_items.inventory_item_id rather than the meal/drink split.
      this.prisma.$queryRaw<{ id: string; name: string; quantity: number; revenue: number; orders: number }[]>`
        SELECT
          oi.inventory_item_id as id,
          MAX(oi.item_name) as name,
          SUM(oi.quantity)::numeric as quantity,
          SUM(oi.amount)::numeric as revenue,
          COUNT(DISTINCT oi.order_id)::integer as orders
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        WHERE o.organization_id = ${organizationId}
          AND o.customer_id = ${id}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND oi.inventory_item_id IS NOT NULL
        GROUP BY oi.inventory_item_id
        ORDER BY revenue DESC
        LIMIT 5
      `,
      this.prisma.$queryRaw<{ dow: number; count: number }[]>`
        SELECT
          EXTRACT(DOW FROM o.closed_at)::integer as dow,
          COUNT(*)::integer as count
        FROM orders o
        WHERE o.organization_id = ${organizationId}
          AND o.customer_id = ${id}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        GROUP BY dow
      `,
    ]);

    const weekdayCounts = WEEKDAY_LABELS.map((day, dow) => ({
      day,
      count: Number(byWeekday.find((w) => w.dow === dow)?.count ?? 0),
    }));

    return {
      lifetimeSales: Number(sales._sum.amount || 0),
      lifetimeOrders: orderAgg._count,
      lastVisit: lastOrder?.closedAt ?? null,
      customerSince: customer.createdAt,
      currentCredit: Math.max(0, -Number(customer.walletBalance)),
      byOrderType: bySource.map((s) => ({
        type: s.source,
        total: Number(s._sum.total || 0),
        count: s._count,
      })),
      topMeals: topMeals.map((m) => ({
        id: m.id,
        name: m.name,
        quantity: Number(m.quantity),
        revenue: Number(m.revenue),
        orders: Number(m.orders),
      })),
      topDrinks: topDrinks.map((m) => ({
        id: m.id,
        name: m.name,
        quantity: Number(m.quantity),
        revenue: Number(m.revenue),
        orders: Number(m.orders),
      })),
      topProducts: topProducts.map((m) => ({
        id: m.id,
        name: m.name,
        quantity: Number(m.quantity),
        revenue: Number(m.revenue),
        orders: Number(m.orders),
      })),
      visitsByWeekday: weekdayCounts,
    };
  }

  async create(organizationId: string, actorId: string, dto: CreateCustomerDto) {
    const { credited: _credited, ...customer } = await this.phoneCapture.createCustomer(
      { organizationId, actorId, source: PhoneCreditSource.CUSTOMER_FORM, noCredit: dto.source === 'IMPORT' },
      dto,
    );
    return customer;
  }

  async update(id: string, organizationId: string, actorId: string, dto: UpdateCustomerDto) {
    const { phone, ...rest } = dto;
    const customer = await this.prisma.customer.findFirst({ where: { id, organizationId }, select: { id: true, phone: true } });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // The number goes through PhoneCaptureService (normalise, uniqueness, one-time credit); the
    // other fields are plain edits. An edit form re-sends the stored number untouched, so an
    // unchanged number is skipped: otherwise a legacy placeholder ("090xxxx") would block even a
    // name change.
    if (phone !== undefined && phone !== customer.phone) {
      await this.phoneCapture.setPhone({ organizationId, actorId, source: PhoneCreditSource.CUSTOMER_FORM }, id, phone);
    }
    return this.prisma.customer.update({ where: { id }, data: rest });
  }

  /**
   * Record (or withdraw) that the customer agreed to receive WhatsApp messages from the restaurant.
   * This is the one consent record every message feature reads; it does not need loyalty and does not
   * enrol anyone. A staff member ticking it for a customer is a personal yes: it replaces a bulk
   * confirmation, and clears an earlier STOP (the customer has just said yes again).
   */
  async setMessageConsent(id: string, organizationId: string, actorId: string, consent: boolean) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
      select: { id: true, phone: true, messageConsentAt: true, messageConsentBatchId: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    if (!consent) {
      return this.prisma.customer.update({
        where: { id },
        data: { messageConsentAt: null, messageConsentById: null, messageConsentBatchId: null },
      });
    }
    if (!customer.phone) throw new BadRequestException('Add a phone number first');
    if (customer.messageConsentAt && !customer.messageConsentBatchId) return this.prisma.customer.findUniqueOrThrow({ where: { id } });
    return this.prisma.customer.update({
      where: { id },
      data: { messageConsentAt: new Date(), messageConsentById: actorId, messageConsentBatchId: null, messageOptedOutAt: null },
    });
  }

  // Customers a bulk confirmation could cover: a valid number, no consent yet, and never said STOP.
  private async bulkCandidates(organizationId: string, scope: BulkConsentScope): Promise<string[]> {
    const org = await this.prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { phoneCountry: true, phoneBlocklist: true },
    });
    const rows = await this.prisma.customer.findMany({
      where: {
        organizationId,
        phone: { not: null },
        messageConsentAt: null,
        messageOptedOutAt: null,
        ...(scope === 'REGULARS' ? { wrapped: { some: { revokedAt: null } } } : {}),
      },
      select: { id: true, phone: true },
    });
    return rows.filter((r) => r.phone && normalisePhone(r.phone, org.phoneCountry, org.phoneBlocklist).ok).map((r) => r.id);
  }

  /** What a bulk confirmation would cover, and the owner's recent bulk batches (for undo). */
  async bulkConsentPreview(organizationId: string) {
    const [regulars, all, optedOut, batches] = await Promise.all([
      this.bulkCandidates(organizationId, 'REGULARS'),
      this.bulkCandidates(organizationId, 'ALL'),
      this.prisma.customer.count({ where: { organizationId, messageOptedOutAt: { not: null } } }),
      this.prisma.$queryRaw<{ batch_id: string; customers: bigint; recorded_at: Date }[]>`
        SELECT message_consent_batch_id AS batch_id, count(*) AS customers, max(message_consent_at) AS recorded_at
        FROM customers
        WHERE organization_id = ${organizationId} AND message_consent_batch_id IS NOT NULL
        GROUP BY message_consent_batch_id
        ORDER BY max(message_consent_at) DESC
        LIMIT 5`,
    ]);
    return {
      regulars: regulars.length,
      all: all.length,
      optedOut,
      batches: batches.map((b) => ({ batchId: b.batch_id, customers: Number(b.customers), recordedAt: b.recorded_at })),
    };
  }

  /**
   * The owner confirms, once, that these customers agreed to be messaged. Each gets the ordinary
   * consent record plus a batch id, so it is never mistaken for the customer's own yes and can be
   * undone. Anyone who already has consent, or who replied STOP, is left exactly as they are.
   */
  async bulkRecordConsent(organizationId: string, actorId: string, scope: BulkConsentScope) {
    const ids = await this.bulkCandidates(organizationId, scope);
    const batchId = randomUUID();
    const now = new Date();
    let recorded = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const res = await this.prisma.customer.updateMany({
        // Re-checked in the write so a customer who said STOP a moment ago is never overwritten.
        where: { id: { in: ids.slice(i, i + 500) }, organizationId, messageConsentAt: null, messageOptedOutAt: null },
        data: { messageConsentAt: now, messageConsentById: actorId, messageConsentBatchId: batchId },
      });
      recorded += res.count;
    }
    return { batchId, recorded };
  }

  /** Takes back one bulk confirmation. Customers who have since confirmed personally keep theirs. */
  async undoBulkConsent(organizationId: string, batchId: string) {
    const res = await this.prisma.customer.updateMany({
      where: { organizationId, messageConsentBatchId: batchId },
      data: { messageConsentAt: null, messageConsentById: null, messageConsentBatchId: null },
    });
    return { removed: res.count };
  }

  async updateCreditLimit(id: string, organizationId: string, userId: string, dto: UpdateCustomerCreditDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const previousLimit = Number(customer.creditLimit);
    // Saving an unchanged limit adds nothing, unless it was set before changes were recorded: then
    // saving it again is how a manager puts their name to it.
    const recorded =
      previousLimit !== dto.creditLimit ||
      (dto.creditLimit > 0 && (await this.prisma.customerCreditChange.count({ where: { customerId: id } })) === 0);

    return this.prisma.customer.update({
      where: { id },
      data: {
        creditLimit: dto.creditLimit,
        ...(recorded && {
          creditChanges: { create: { organizationId, previousLimit, newLimit: dto.creditLimit, changedById: userId } },
        }),
      },
    });
  }

  async remove(id: string, organizationId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // Always soft-delete: Order.customerId uses onDelete SetNull, so a hard
    // delete would silently strip the customer link off historical orders.
    await this.prisma.customer.update({
      where: { id },
      data: { isActive: false },
    });

    return { message: 'Customer deactivated' };
  }

  /**
   * A customer added from a transfer turns out to be someone already saved: their orders and later
   * transfers go to that customer, and the added record is retired. Only for records nobody has
   * made real yet, so no wallet money or loyalty spend ever has to move.
   */
  async linkToCustomer(organizationId: string, id: string, targetCustomerId: string) {
    if (id === targetCustomerId) throw new BadRequestException('Pick a different customer');

    const [source, target] = await Promise.all([
      this.prisma.customer.findFirst({
        where: { id, organizationId, isActive: true },
        select: {
          autoAddedAt: true,
          phone: true,
          isMember: true,
          walletBalance: true,
          _count: { select: { walletTransactions: true } },
        },
      }),
      this.prisma.customer.findFirst({
        where: { id: targetCustomerId, organizationId, isActive: true },
        select: { id: true, name: true, autoAddedAt: true, phone: true },
      }),
    ]);
    if (!source || !target) throw new NotFoundException('Customer not found');
    if (!source.autoAddedAt || source.phone || source.isMember || Number(source.walletBalance) !== 0 || source._count.walletTransactions > 0) {
      throw new BadRequestException('Only a customer added from a transfer, with no phone number or wallet history, can be linked');
    }
    if (target.autoAddedAt && !target.phone) {
      throw new BadRequestException('Link to a customer you added, not another one from a transfer');
    }

    await this.prisma.$transaction(async (tx) => {
      // The same lock the webhook takes per payer, so a transfer arriving now can't land on the old record.
      const senders = await tx.moniepointSender.findMany({
        where: { organizationId, customerId: id, payerKey: { not: null } },
        distinct: ['payerKey'],
        select: { payerKey: true },
      });
      for (const { payerKey } of senders) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}|${payerKey}`}))`;
      }
      // Retiring first also stops two people linking the same record to different customers.
      const retired = await tx.customer.updateMany({ where: { id, organizationId, isActive: true }, data: { isActive: false } });
      if (retired.count === 0) throw new BadRequestException('This customer has just been linked or removed');
      await tx.order.updateMany({ where: { organizationId, customerId: id }, data: { customerId: targetCustomerId } });
      await tx.moniepointSender.updateMany({ where: { organizationId, customerId: id }, data: { customerId: targetCustomerId } });
    });

    return { id: target.id, name: target.name };
  }
}
