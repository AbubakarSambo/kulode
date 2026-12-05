import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, OrderStatus, PhoneCreditSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerDto, UpdateCustomerDto, UpdateCustomerCreditDto, CustomerFilterDto } from './dto';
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
   * enrol anyone. Granting again keeps the original time and person.
   */
  async setMessageConsent(id: string, organizationId: string, actorId: string, consent: boolean) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
      select: { id: true, phone: true, messageConsentAt: true },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    if (!consent) {
      return this.prisma.customer.update({ where: { id }, data: { messageConsentAt: null, messageConsentById: null } });
    }
    if (!customer.phone) throw new BadRequestException('Add a phone number first');
    if (customer.messageConsentAt) return this.prisma.customer.findUniqueOrThrow({ where: { id } });
    return this.prisma.customer.update({ where: { id }, data: { messageConsentAt: new Date(), messageConsentById: actorId } });
  }

  async updateCreditLimit(id: string, organizationId: string, dto: UpdateCustomerCreditDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, organizationId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return this.prisma.customer.update({
      where: { id },
      data: { creditLimit: dto.creditLimit },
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
}
