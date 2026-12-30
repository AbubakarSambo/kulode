import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { applyShiftHours, businessDateFor, periodDates, SHIFT_HOURS_SELECT, ShiftHours, shiftHoursOf } from '../../common';
import { ReportFilterDto, ReportPeriod } from '../reports/dto';
import { splitWalletDebit } from '../shifts/shift-report-figures';
import { classifyPaymentMethod } from '../../common/payment-method-kind';
import { usdTotal } from './usd-amount';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The window a period's figures are compared against: the same window one period earlier, cut off
 * at the same point in the period that `now` has reached.
 *
 * Shifting back by whole days (not by the window's raw length) keeps business-day windows
 * aligned — an 08:00→02:00 "today" spans 18h, and stepping back 18h from 08:00 would compare
 * against yesterday from 14:00, missing lunch entirely. Cutting off at `now` keeps an
 * in-progress period honest: today-so-far is compared with yesterday up to the same time of
 * day, not with all of yesterday, which made every restaurant look ~70% down every afternoon.
 */
export function previousComparableRange(startDate: Date, endDate: Date, now: Date): { startDate: Date; endDate: Date } {
  const back = Math.ceil((endDate.getTime() - startDate.getTime() + 1) / DAY_MS) * DAY_MS;
  const effectiveEnd = Math.max(Math.min(endDate.getTime(), now.getTime()), startDate.getTime());
  return {
    startDate: new Date(startDate.getTime() - back),
    endDate: new Date(effectiveEnd - back),
  };
}

export function percentageChange(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

@Injectable()
export class PosDashboardService {
  constructor(private prisma: PrismaService) {}

  private async getOrgShiftHours(organizationId: string): Promise<ShiftHours> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: SHIFT_HOURS_SELECT,
    });
    return shiftHoursOf(org);
  }

  private async getDateRange(organizationId: string, filter: ReportFilterDto): Promise<{ startDate: Date; endDate: Date }> {
    const shift = await this.getOrgShiftHours(organizationId);
    // Counted from the business day the restaurant is in now (in its own timezone), so at 3am
    // under a 06:00 start "today" is still last night's trading.
    const today = businessDateFor(new Date(), shift);
    const { from, to } = periodDates(filter.period, today, { startDate: filter.startDate, endDate: filter.endDate });
    return applyShiftHours(from, to, shift);
  }


  // Money paid back in a period on sales closed before it (a return of an old sale). Negative, or 0.
  // Refunds on sales closed inside the period are already negative payments among that period's
  // sales payments, so they are not counted again here.
  private async refundsOnEarlierOrders(
    organizationId: string,
    startDate: Date,
    endDate: Date,
    notComplimentary: Prisma.PaymentWhereInput,
  ) {
    const agg = await this.prisma.payment.aggregate({
      where: {
        organizationId,
        orderId: { not: null },
        ...notComplimentary,
        amount: { lt: 0 },
        createdAt: { gte: startDate, lte: endDate },
        order: { closedAt: { lt: startDate } },
      },
      _sum: { amount: true },
    });
    return Number(agg._sum.amount || 0);
  }

  // Credit taken through wallets on orders closed in the period: the part of each wallet charge
  // that pushed the customer's balance below zero (see splitWalletDebit). Charges later reversed
  // by "reassign wallet payment" are skipped.
  private async walletCreditForOrdersClosed(organizationId: string, startDate: Date, endDate: Date) {
    const debits = await this.prisma.walletTransaction.findMany({
      where: {
        organizationId,
        type: 'ORDER_DEBIT',
        order: {
          status: { in: [OrderStatus.CLOSED_PAID, OrderStatus.CLOSED_UNPAID] },
          closedAt: { gte: startDate, lte: endDate },
        },
      },
      select: { id: true, amount: true, balanceBefore: true },
    });
    if (debits.length === 0) return 0;

    const reversals = await this.prisma.walletTransaction.findMany({
      where: { organizationId, type: 'REFUND', reference: { in: debits.map((d) => d.id) } },
      select: { reference: true },
    });
    const reversed = new Set(reversals.map((r) => r.reference));

    return debits
      .filter((d) => !reversed.has(d.id))
      .reduce((sum, d) => sum + splitWalletDebit(Number(d.amount), Number(d.balanceBefore)).onCredit, 0);
  }

  // Items priced in US dollars carry a naira price of 0, so no naira sum includes them. They are
  // totalled here to be shown beside the naira figures, never converted or added to them.
  private async usdFigures(organizationId: string, startDate: Date, endDate: Date) {
    const select = { orderId: true, quantity: true, usdUnitPrice: true, order: { select: { total: true } } };
    const [closed, open] = await Promise.all([
      this.prisma.orderItem.findMany({
        where: {
          usdUnitPrice: { not: null },
          order: { organizationId, status: { in: [OrderStatus.CLOSED_PAID, OrderStatus.CLOSED_UNPAID] }, closedAt: { gte: startDate, lte: endDate } },
        },
        select,
      }),
      // A live snapshot, like the naira total of open orders.
      this.prisma.orderItem.findMany({
        where: {
          usdUnitPrice: { not: null },
          order: { organizationId, status: { in: [OrderStatus.OPEN, OrderStatus.IN_KITCHEN, OrderStatus.READY] } },
        },
        select,
      }),
    ]);
    const orderIds = (lines: typeof closed) => new Set(lines.map((l) => l.orderId)).size;
    return {
      total: usdTotal(closed),
      orderCount: orderIds(closed),
      // Orders with nothing charged in naira. They are left out of the naira average.
      dollarOnlyOrderCount: orderIds(closed.filter((l) => Number(l.order.total) === 0)),
      openTotal: usdTotal(open),
    };
  }

  /**
   * The live "where are we today" figures for the strip above the POS pages: what's been paid
   * and what's still open, for the current business day of this branch (org). Both are order
   * totals, so paid + open is the day's sales so far if everything open gets paid. Paid is keyed
   * off closedAt (an order opened last night and paid this morning counts today); open is keyed
   * off createdAt so an order abandoned days ago doesn't sit in today's number forever. CLOSED_UNPAID
   * counts as open — it's marked ready for payment but no money has fully landed — and its
   * closedAt can be null after a partial payment, so it can't be bucketed by that.
   *
   * Off unless the org has turned on showTakingsStrip — checked here, not just in the client, so
   * the figures never leave the server for an org that doesn't want the floor seeing them.
   */
  async getTodayTakings(organizationId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { ...SHIFT_HOURS_SELECT, showTakingsStrip: true },
    });
    if (!org?.showTakingsStrip) return { enabled: false as const };
    const shift = shiftHoursOf(org);
    const businessToday = businessDateFor(new Date(), shift);
    const { startDate, endDate } = applyShiftHours(businessToday, businessToday, shift);

    const [paidAgg, returnedAgg, openAgg] = await Promise.all([
      this.prisma.order.aggregate({
        where: { organizationId, status: OrderStatus.CLOSED_PAID, closedAt: { gte: startDate, lte: endDate } },
        _count: true,
        _sum: { total: true },
      }),
      // Goods taken back today come off today's takings, whenever they were sold.
      this.prisma.saleReturn.aggregate({
        where: { organizationId, createdAt: { gte: startDate, lte: endDate } },
        _sum: { refundAmount: true },
      }),
      this.prisma.order.aggregate({
        where: {
          organizationId,
          status: { in: [OrderStatus.OPEN, OrderStatus.IN_KITCHEN, OrderStatus.READY, OrderStatus.CLOSED_UNPAID] },
          createdAt: { gte: startDate, lte: endDate },
        },
        _count: true,
        _sum: { total: true },
      }),
    ]);

    const paid = Number(paidAgg._sum.total || 0) - Number(returnedAgg._sum.refundAmount || 0);
    const open = Number(openAgg._sum.total || 0);

    return {
      enabled: true as const,
      period: { startDate, endDate },
      paid: { count: paidAgg._count, amount: paid },
      open: { count: openAgg._count, amount: open },
      total: paid + open,
    };
  }

  /**
   * The Sales card's figures for one org: money received, the change on the previous period, and
   * the paid/owed/open breakdown. The single source for both the POS dashboard and the
   * "All businesses" view, so the two can't disagree.
   */
  async getSalesBox(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);
    const prevRange = previousComparableRange(startDate, endDate, new Date());

    // Sales/byPaymentMethod are keyed off the *order's* closedAt (not the payment's own
    // paymentDate) and restricted to actually-closed orders — the same universe orderCount,
    // topItems and topStaff use. Otherwise a partial payment recorded against an order
    // that's still OPEN (or was later reopened, clearing closedAt) would inflate "Sales" for a
    // period that shows 0 orders, since payment.paymentDate and order.closedAt can diverge.
    const closedOrderFilter = {
      status: { in: [OrderStatus.CLOSED_PAID, OrderStatus.CLOSED_UNPAID] },
    };

    // Complimentary payment types are comps, not takings: kept out of sales and shown on their own
    // line. Inactive (deleted) types count too — their old payments are still comps.
    const complimentaryNames = (
      await this.prisma.paymentType.findMany({ where: { organizationId, isComplimentary: true }, select: { name: true } })
    ).map((p) => p.name);
    const notComplimentary = complimentaryNames.length > 0 ? { paymentMethod: { notIn: complimentaryNames } } : {};

    const [sales, prevSales, closedPaidAgg, closedUnpaidAgg, openAgg, byMethod, unpaidNowAgg, walletDebtAgg] = await Promise.all([
      this.prisma.payment.aggregate({
        where: {
          organizationId,
          orderId: { not: null },
          ...notComplimentary,
          order: { ...closedOrderFilter, closedAt: { gte: startDate, lte: endDate } },
        },
        _sum: { amount: true },
        _count: true,
      }),
      this.prisma.payment.aggregate({
        where: {
          organizationId,
          orderId: { not: null },
          ...notComplimentary,
          order: { ...closedOrderFilter, closedAt: { gte: prevRange.startDate, lte: prevRange.endDate } },
        },
        _sum: { amount: true },
      }),
      this.prisma.order.aggregate({
        where: { organizationId, status: OrderStatus.CLOSED_PAID, closedAt: { gte: startDate, lte: endDate } },
        _count: true,
        _sum: { total: true },
      }),
      this.prisma.order.aggregate({
        where: { organizationId, status: OrderStatus.CLOSED_UNPAID, closedAt: { gte: startDate, lte: endDate } },
        _count: true,
        _sum: { total: true, amountPaid: true },
      }),
      // Open orders have no closedAt to bucket by, so this is a live snapshot of what's
      // currently open — not scoped to the selected period like the closed buckets above.
      this.prisma.order.aggregate({
        where: { organizationId, status: { in: [OrderStatus.OPEN, OrderStatus.IN_KITCHEN, OrderStatus.READY] } },
        _count: true,
        _sum: { total: true },
      }),
      this.prisma.payment.groupBy({
        by: ['paymentMethod'],
        where: {
          organizationId,
          orderId: { not: null },
          ...notComplimentary,
          order: { ...closedOrderFilter, closedAt: { gte: startDate, lte: endDate } },
        },
        _sum: { amount: true },
        _count: true,
        // Descending by total — the client reads index 0 as "Top Method", so order matters here.
        orderBy: { _sum: { amount: 'desc' } },
      }),
      // What's owed right now, whatever the period: bills closed unpaid that haven't been settled
      // (all time, not bucketed by closedAt) and customers sitting below zero on their wallet.
      // Same universe as the customers' "owing" summary (active customers only).
      this.prisma.order.aggregate({
        where: { organizationId, status: OrderStatus.CLOSED_UNPAID },
        _count: true,
        _sum: { total: true, amountPaid: true },
      }),
      this.prisma.customer.aggregate({
        where: { organizationId, isActive: true, walletBalance: { lt: 0 } },
        _count: true,
        _sum: { walletBalance: true },
      }),
    ]);

    const [walletCredit, prevWalletCredit, refunds, prevRefunds] = await Promise.all([
      this.walletCreditForOrdersClosed(organizationId, startDate, endDate),
      this.walletCreditForOrdersClosed(organizationId, prevRange.startDate, prevRange.endDate),
      this.refundsOnEarlierOrders(organizationId, startDate, endDate, notComplimentary),
      this.refundsOnEarlierOrders(organizationId, prevRange.startDate, prevRange.endDate, notComplimentary),
    ]);

    // "Sales" is money actually received. A wallet charge past the customer's balance is recorded
    // as a full payment (the order closes paid), but the over-balance part is credit the customer
    // still owes — so it comes out of Sales, in both periods so the % change compares like with like.
    const complimentaryAgg =
      complimentaryNames.length > 0
        ? await this.prisma.payment.aggregate({
            where: {
              organizationId,
              orderId: { not: null },
              paymentMethod: { in: complimentaryNames },
              order: { ...closedOrderFilter, closedAt: { gte: startDate, lte: endDate } },
            },
            _sum: { amount: true },
            _count: true,
          })
        : null;

    // Money paid back in the period for sales closed before it. A refund on a sale closed inside
    // the period is already a negative payment in `sales`.
    const totalSales = Number(sales._sum.amount || 0) - walletCredit + refunds;
    const prevTotalSales = Number(prevSales._sum.amount || 0) - prevWalletCredit + prevRefunds;

    const closedPaidTotal = Number(closedPaidAgg._sum.total || 0);
    const closedUnpaidTotal = Number(closedUnpaidAgg._sum.total || 0);
    const closedUnpaidCollected = Number(closedUnpaidAgg._sum.amountPaid || 0);
    const openTotal = Number(openAgg._sum.total || 0);
    const unpaidNow = Number(unpaidNowAgg._sum.total || 0) - Number(unpaidNowAgg._sum.amountPaid || 0);
    const walletDebtNow = -Number(walletDebtAgg._sum.walletBalance || 0);

    const usd = await this.usdFigures(organizationId, startDate, endDate);

    return {
      period: { startDate, endDate },
      usd,
      sales: {
        total: totalSales,
        change: percentageChange(totalSales, prevTotalSales),
        paymentCount: sales._count,
      },
      previousSalesTotal: prevTotalSales,
      orderCount: closedPaidAgg._count + closedUnpaidAgg._count,
      // Powers the composite Orders card: Total = closed (paid + unpaid) + currently-open, so a
      // period with a lot of unpaid or still-open orders doesn't just look like "low sales."
      orderBreakdown: {
        total: closedPaidAgg._count + closedUnpaidAgg._count + openAgg._count,
        closedPaid: { count: closedPaidAgg._count, amount: closedPaidTotal },
        closedUnpaid: {
          count: closedUnpaidAgg._count,
          amount: closedUnpaidTotal,
          outstanding: closedUnpaidTotal - closedUnpaidCollected,
        },
        // Paid orders that were charged to a wallet past its balance: they close as paid, but the
        // customer still owes that part. Shown alongside "owed" so it isn't hidden.
        walletCredit,
        // Live snapshot, not period-scoped — see the query above.
        open: { count: openAgg._count, amount: openTotal },
      },
      // Live balance owed to the business right now. Unlike paymentBreakdown.owed (only what the
      // orders closed in this period left owing) it does not change with the selected period.
      outstandingNow: {
        unpaidBills: { count: unpaidNowAgg._count, amount: unpaidNow },
        walletDebt: { count: walletDebtAgg._count, amount: walletDebtNow },
        total: unpaidNow + walletDebtNow,
      },
      byPaymentMethod: byMethod.map((m) => ({
        method: m.paymentMethod,
        total: Number(m._sum.amount || 0),
        count: m._count,
      })),
      // The Sales card's lines. Sales = paid + other: money actually received, so complimentary
      // payments and the wallet-credit part of wallet charges are outside it. Counts are payments.
      paymentBreakdown: this.buildPaymentBreakdown(byMethod, walletCredit, complimentaryAgg, closedUnpaidTotal - closedUnpaidCollected),
    };
  }

  async getSummary(organizationId: string, filter: ReportFilterDto) {
    const { previousSalesTotal: _previous, ...box } = await this.getSalesBox(organizationId, filter);
    const { startDate, endDate } = box.period;

    const [bySource, topItems, topStaff] = await Promise.all([
      // order.source, not payment.paymentMethod — a sale's "source" (dine-in/takeaway/delivery/
      // etc.) is an attribute of the order itself, not of how it was paid for.
      this.prisma.order.groupBy({
        by: ['source'],
        where: { organizationId, status: { in: [OrderStatus.CLOSED_PAID, OrderStatus.CLOSED_UNPAID] }, closedAt: { gte: startDate, lte: endDate } },
        _sum: { total: true },
        _count: true,
        orderBy: { _sum: { total: 'desc' } },
      }),
      // A retail line has no menu item: it points at the inventory item that was sold.
      this.prisma.$queryRaw<{ id: string; menuItemId: string | null; name: string; quantity: number; revenue: number; orders: number }[]>`
        SELECT
          COALESCE(oi.menu_item_id, oi.inventory_item_id) as id,
          oi.menu_item_id as "menuItemId",
          COALESCE(mi.name, ii.name) as name,
          SUM(oi.quantity)::numeric as quantity,
          SUM(oi.amount)::numeric as revenue,
          COUNT(DISTINCT oi.order_id)::integer as orders
        FROM order_items oi
        JOIN orders o ON oi.order_id = o.id
        LEFT JOIN menu_items mi ON oi.menu_item_id = mi.id
        LEFT JOIN inventory_items ii ON oi.inventory_item_id = ii.id
        WHERE o.organization_id = ${organizationId}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND o.closed_at >= ${startDate}
          AND o.closed_at <= ${endDate}
          AND COALESCE(mi.id, ii.id) IS NOT NULL
        GROUP BY oi.menu_item_id, oi.inventory_item_id, mi.name, ii.name
        ORDER BY revenue DESC
        LIMIT 10
      `,
      // Attributed to the waiter when one's assigned, else whoever created the order (e.g. a
      // cashier ringing up a walk-in with no waiter) — every closed order has a createdById, so
      // this sums to the same total as the orders count above, unlike a waiter-only breakdown.
      this.prisma.$queryRaw<{ id: string; name: string; revenue: number; orders: number }[]>`
        SELECT
          COALESCE(o.waiter_id, o.created_by) as id,
          u.first_name || ' ' || u.last_name as name,
          SUM(o.total)::numeric as revenue,
          COUNT(*)::integer as orders
        FROM orders o
        JOIN users u ON u.id = COALESCE(o.waiter_id, o.created_by)
        WHERE o.organization_id = ${organizationId}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND o.closed_at >= ${startDate}
          AND o.closed_at <= ${endDate}
        GROUP BY COALESCE(o.waiter_id, o.created_by), u.first_name, u.last_name
        ORDER BY revenue DESC
        LIMIT 10
      `,
    ]);

    const nairaOrderCount = box.orderCount - box.usd.dollarOnlyOrderCount;

    return {
      ...box,
      avgOrderValue: nairaOrderCount > 0 ? box.sales.total / nairaOrderCount : 0,
      byOrderType: bySource.map((s) => ({
        type: s.source,
        total: Number(s._sum.total || 0),
        count: s._count,
      })),
      topItems: topItems.map((i) => ({
        id: i.id,
        menuItemId: i.menuItemId,
        name: i.name,
        quantity: Number(i.quantity),
        revenue: Number(i.revenue),
        orders: Number(i.orders),
      })),
      topStaff: topStaff.map((w) => ({
        id: w.id,
        name: w.name,
        revenue: Number(w.revenue),
        orders: Number(w.orders),
      })),
    };
  }

  private buildPaymentBreakdown(
    byMethod: Array<{ paymentMethod: string; _sum: { amount: Prisma.Decimal | null }; _count: number }>,
    walletCredit: number,
    complimentaryAgg: { _sum: { amount: Prisma.Decimal | null }; _count: number } | null,
    unpaidOutstanding: number,
  ) {
    const paid = { count: 0, amount: 0 };
    const other = { count: 0, amount: 0 };
    for (const m of byMethod) {
      const bucket = classifyPaymentMethod(m.paymentMethod) === 'other' ? other : paid;
      bucket.count += m._count;
      bucket.amount += Number(m._sum.amount || 0);
    }
    // A wallet charge past the customer's balance is recorded as a full payment but is really credit
    // still owed — it leaves Paid and joins Owed.
    paid.amount -= walletCredit;
    return {
      paid,
      other,
      complimentary: { count: complimentaryAgg?._count ?? 0, amount: Number(complimentaryAgg?._sum.amount || 0) },
      owed: { amount: unpaidOutstanding + walletCredit, onWalletCredit: walletCredit },
    };
  }

  async getTrend(organizationId: string, filter: ReportFilterDto) {
    const { startDate, endDate } = await this.getDateRange(organizationId, filter);
    const shift = await this.getOrgShiftHours(organizationId);

    // A single business day (Today/Yesterday, or a one-day Custom range) has nothing to show a
    // day-over-day trend across — bucketing it by day would always collapse to one point, and
    // the dashboard hides the whole card rather than plot a "trend" with nothing to compare
    // against. Bucket by hour within the shift instead so it still shows something meaningful
    // (e.g. the lunch vs. dinner rush). 25h (not 24h) gives slack for an overnight shift whose
    // configured end time sits a few minutes past its start time on the clock.
    const isSingleBusinessDay = endDate.getTime() - startDate.getTime() <= 25 * 60 * 60 * 1000;
    if (isSingleBusinessDay) {
      const hourly = await this.prisma.$queryRaw<{ bucket: Date; total: number; count: number }[]>`
        SELECT
          DATE_TRUNC('hour', o.closed_at AT TIME ZONE 'UTC' AT TIME ZONE ${shift.timezone}) as bucket,
          SUM(p.amount)::numeric as total,
          COUNT(*)::integer as count
        FROM payments p
        JOIN orders o ON o.id = p.order_id
        WHERE p.organization_id = ${organizationId}
          AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
          AND o.closed_at >= ${startDate}
          AND o.closed_at <= ${endDate}
        GROUP BY bucket
        ORDER BY bucket
      `;

      return {
        period: { startDate, endDate },
        // Bucketed on the restaurant's own clock (closed_at is stored as UTC), sorted in time
        // order (correct across a midnight-crossing shift), then rendered as a bare "HH:00" label —
        // the date part would just repeat/flip partway through a single shift. The bucket comes
        // back as a zone-less timestamp, which the driver reads as UTC, so its UTC hour IS the
        // restaurant's local hour, independent of the Node process's own TZ.
        daily: hourly.map((h) => ({
          day: `${String(new Date(h.bucket).getUTCHours()).padStart(2, '0')}:00`,
          total: Number(h.total),
          count: Number(h.count),
        })),
      };
    }

    // "HH:mm" -> "HH:mm:00", a valid Postgres interval literal.
    const shiftStartInterval = `${shift.shiftStartTime}:00`;

    // Bucketed by the order's closed_at (not the payment's own payment_date) so the trend line
    // sums to the same totals getSummary reports for the same range — see the comment there.
    //
    // Bucketed by *business* day in the org's own timezone (closed_at is stored as UTC), not
    // literal calendar date: this org's day is anchored on its
    // shift hours (e.g. 05:00 -> 04:59 the next calendar date), same convention as
    // applyShiftHours/getDateRange above. Grouping by the raw date instead would split one
    // overnight shift's sales across the midnight boundary into two lopsided buckets — for a
    // single-business-day period like "Yesterday" that's not a trend at all, just two arbitrary
    // fragments of the same shift rendered as if they were separate days.
    // Grouped by the "day" output alias, not by repeating the TO_CHAR(...) expression a second
    // time — each textual occurrence of an interpolated value becomes its own bound parameter,
    // so a repeated expression binds two separate parameters for what's really the same literal
    // value, and Postgres's GROUP BY validity check doesn't know they'll always match at
    // execution time. Postgres explicitly allows grouping by an output column alias, so this
    // sidesteps the issue rather than fighting it.
    const daily = await this.prisma.$queryRaw<{ day: string; total: number; count: number }[]>`
      SELECT
        TO_CHAR((o.closed_at AT TIME ZONE 'UTC' AT TIME ZONE ${shift.timezone}) - ${shiftStartInterval}::interval, 'YYYY-MM-DD') as day,
        SUM(p.amount)::numeric as total,
        COUNT(*)::integer as count
      FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.organization_id = ${organizationId}
        AND o.status IN ('CLOSED_PAID', 'CLOSED_UNPAID')
        AND o.closed_at >= ${startDate}
        AND o.closed_at <= ${endDate}
      GROUP BY day
      ORDER BY day
    `;

    return {
      period: { startDate, endDate },
      daily: daily.map((d) => ({ day: d.day, total: Number(d.total), count: Number(d.count) })),
    };
  }
}
