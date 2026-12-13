import { Injectable } from '@nestjs/common';
import { BillingPeriod, OrgModule, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { liveOrgWhere, PAID_PLAN_TIERS, PLATFORM_DATA_START } from '../../common/platform-data';
import {
  AGENT_OFFLINE_AFTER_MS,
  businessDayKey,
  businessDayStart,
  changeFromUsual,
  DAY_MS,
  DayStats,
  EMPTY_DAY,
  findIssues,
  isQuietForThisHour,
  SEVERITY_RANK,
} from './war-room.rules';

/** Today, the last 7 full days, and the 4 weeks before those. */
const HISTORY_DAYS = 36;
const SPARKLINE_DAYS = 14;
const MONTHS_PER_PERIOD: Record<BillingPeriod, number> = { MONTHLY: 1, QUARTERLY: 3, BIANNUAL: 6, ANNUAL: 12 };

@Injectable()
export class WarRoomService {
  constructor(private prisma: PrismaService) {}

  async getWarRoom(now: Date = new Date()) {
    const todayStart = businessDayStart(now);
    const historyStart = new Date(
      Math.max(todayStart.getTime() - (HISTORY_DAYS - 1) * DAY_MS, PLATFORM_DATA_START.getTime()),
    );
    const weekStart = new Date(Math.max(now.getTime() - 7 * DAY_MS, PLATFORM_DATA_START.getTime()));
    const secondsIntoDay = Math.floor((now.getTime() - todayStart.getTime()) / 1000);
    const hourAgo = now.getTime() - 60 * 60 * 1000;

    const orgs = await this.prisma.organization.findMany({
      where: liveOrgWhere(now),
      select: {
        id: true,
        name: true,
        createdAt: true,
        enabledModules: true,
        planTier: true,
        subscriptionStatus: true,
        isGrandfathered: true,
        trialEndDate: true,
        subscriptionEndDate: true,
        printAgentToken: true,
        printAgentLastSeenAt: true,
      },
    });
    const orgIds = orgs.map((o) => o.id);

    const [dayRows, orderSpans, printRows, invoiceSpans, invoicesThisWeek, payments] = await Promise.all([
      // created_at is UTC with no zone, and 5am Lagos is 04:00 UTC, so taking 4 hours off gives the
      // business day it belongs to and how far into that day it was placed.
      this.prisma.$queryRaw<Array<DayStats & { organizationId: string; day: string }>>`
        SELECT organization_id AS "organizationId",
               to_char(created_at - interval '4 hours', 'YYYY-MM-DD') AS day,
               COUNT(*)::int AS orders,
               COALESCE(SUM(total), 0)::float8 AS sales,
               (COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (created_at - interval '4 hours')::time) <= ${secondsIntoDay}))::int
                 AS "ordersByNow",
               COALESCE(SUM(total) FILTER (WHERE EXTRACT(EPOCH FROM (created_at - interval '4 hours')::time) <= ${secondsIntoDay}), 0)::float8
                 AS "salesByNow"
        FROM orders
        WHERE organization_id = ANY(${orgIds}::text[])
          AND created_at >= (${historyStart}::timestamptz AT TIME ZONE 'UTC')
          AND status NOT IN ('CANCELLED', 'MERGED', 'DRAFT')
        GROUP BY 1, 2`,
      this.prisma.order.groupBy({
        by: ['organizationId'],
        where: {
          organizationId: { in: orgIds },
          createdAt: { gte: PLATFORM_DATA_START },
          status: { notIn: ['CANCELLED', 'MERGED', 'DRAFT'] },
        },
        _min: { createdAt: true },
        _max: { createdAt: true },
      }),
      // Test prints have no order and are left out.
      this.prisma.$queryRaw<Array<{ organizationId: string; failedToday: number; failedWeek: number }>>`
        SELECT p.organization_id AS "organizationId",
               (COUNT(*) FILTER (WHERE j.created_at >= (${todayStart}::timestamptz AT TIME ZONE 'UTC')))::int AS "failedToday",
               COUNT(*)::int AS "failedWeek"
        FROM print_jobs j
        JOIN printers p ON p.id = j.printer_id
        WHERE p.organization_id = ANY(${orgIds}::text[])
          AND j.order_id IS NOT NULL
          AND j.status = 'FAILED'
          AND j.created_at >= (${weekStart}::timestamptz AT TIME ZONE 'UTC')
        GROUP BY 1`,
      this.prisma.invoice.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: orgIds }, createdAt: { gte: PLATFORM_DATA_START }, deletedAt: null },
        _count: { id: true },
      }),
      this.prisma.invoice.groupBy({
        by: ['organizationId'],
        where: { organizationId: { in: orgIds }, createdAt: { gte: weekStart }, deletedAt: null },
        _count: { id: true },
      }),
      this.prisma.subscriptionPayment.findMany({
        where: { organizationId: { in: orgIds }, status: 'success', createdAt: { gte: PLATFORM_DATA_START } },
        orderBy: { paidAt: 'desc' },
        select: { organizationId: true, amount: true, billingPeriod: true },
      }),
    ]);

    const days = new Map<string, Map<string, DayStats>>();
    for (const row of dayRows) {
      const byDay = days.get(row.organizationId) ?? new Map<string, DayStats>();
      byDay.set(row.day, row);
      days.set(row.organizationId, byDay);
    }
    const spans = new Map(orderSpans.map((s) => [s.organizationId, s]));
    const prints = new Map(printRows.map((p) => [p.organizationId, p]));
    const invoiced = new Set(invoiceSpans.map((i) => i.organizationId));
    const invoiceWeek = new Map(invoicesThisWeek.map((i) => [i.organizationId, i._count.id]));
    // Newest first, so the first one seen per org is what it pays now.
    const latestPayment = new Map<string, (typeof payments)[number]>();
    for (const payment of payments) {
      if (!latestPayment.has(payment.organizationId)) latestPayment.set(payment.organizationId, payment);
    }

    const venues = orgs.map((org) => {
      const byDay = days.get(org.id);
      const history: DayStats[] = Array.from(
        { length: HISTORY_DAYS },
        (_, i) => byDay?.get(businessDayKey(now, i)) ?? EMPTY_DAY,
      );
      const span = spans.get(org.id);
      const firstOrderAt = span?._min.createdAt ?? null;
      const lastOrderAt = span?._max.createdAt ?? null;
      const daysSinceFirstOrder = firstOrderAt
        ? Math.floor((todayStart.getTime() - businessDayStart(firstOrderAt).getTime()) / DAY_MS)
        : 0;

      const onPaidPlan =
        !org.isGrandfathered &&
        org.subscriptionStatus === SubscriptionStatus.ACTIVE &&
        PAID_PLAN_TIERS.includes(org.planTier);
      const isPaying = onPaidPlan && !!org.subscriptionEndDate && org.subscriptionEndDate > now;
      const payment = latestPayment.get(org.id);
      const monthlyRevenue =
        isPaying && payment ? Number(payment.amount) / MONTHS_PER_PERIOD[payment.billingPeriod] : 0;

      const last7 = history.slice(1, 8);
      const ordersLast7Days = last7.reduce((sum, d) => sum + d.orders, 0) + history[0].orders;
      const usesPos = org.enabledModules !== OrgModule.INVOICING;
      const failed = prints.get(org.id);

      const issues = findIssues({
        now,
        createdAt: org.createdAt,
        isPaying,
        isPastDue: org.subscriptionStatus === SubscriptionStatus.PAST_DUE,
        isTrialing: org.subscriptionStatus === SubscriptionStatus.TRIALING,
        trialEndDate: org.trialEndDate,
        subscriptionEndDate: org.subscriptionEndDate,
        hasPaymentRecord: !!payment,
        usesPos,
        hasEverOrdered: !!firstOrderAt,
        hasEverInvoiced: invoiced.has(org.id),
        orderedInLastHour: !!lastOrderAt && lastOrderAt.getTime() >= hourAgo,
        isPaidPlanWithoutEndDate: onPaidPlan && !org.subscriptionEndDate,
        activityLast7Days: ordersLast7Days + (invoiceWeek.get(org.id) ?? 0),
        quietForThisHour: isQuietForThisHour(history),
        printAgentPaired: !!org.printAgentToken,
        printAgentLastSeenAt: org.printAgentLastSeenAt,
        failedPrintsToday: failed?.failedToday ?? 0,
      });

      return {
        id: org.id,
        name: org.name,
        planTier: org.planTier,
        subscriptionStatus: org.subscriptionStatus,
        isGrandfathered: org.isGrandfathered,
        isPaying,
        monthlyRevenue,
        planEndsAt:
          org.subscriptionStatus === SubscriptionStatus.TRIALING ? org.trialEndDate : org.subscriptionEndDate,
        today: history[0],
        sameTimeLastWeek: { orders: history[7].ordersByNow, sales: history[7].salesByNow },
        week: {
          orders: ordersLast7Days,
          sales: last7.reduce((sum, d) => sum + d.sales, 0) + history[0].sales,
        },
        changeFromUsual: changeFromUsual(history, daysSinceFirstOrder),
        /** Oldest first; the last entry is today. */
        sparkline: history.slice(0, SPARKLINE_DAYS).map((d) => d.orders).reverse(),
        firstOrderAt,
        lastOrderAt,
        printAgent: !org.printAgentToken
          ? ('NONE' as const)
          : org.printAgentLastSeenAt && now.getTime() - org.printAgentLastSeenAt.getTime() <= AGENT_OFFLINE_AFTER_MS
            ? ('ONLINE' as const)
            : ('OFFLINE' as const),
        failedPrintsWeek: failed?.failedWeek ?? 0,
        issues,
      };
    });

    const total = (pick: (v: (typeof venues)[number]) => number) => venues.reduce((sum, v) => sum + pick(v), 0);

    return {
      generatedAt: now,
      dataStart: PLATFORM_DATA_START,
      summary: {
        ordersToday: total((v) => v.today.orders),
        ordersSameTimeLastWeek: total((v) => v.sameTimeLastWeek.orders),
        salesToday: total((v) => v.today.sales),
        salesSameTimeLastWeek: total((v) => v.sameTimeLastWeek.sales),
        venuesTradingNow: venues.filter((v) => v.lastOrderAt && v.lastOrderAt.getTime() >= hourAgo).length,
        venuesOrderedToday: venues.filter((v) => v.today.orders > 0).length,
        venuesActiveWeek: venues.filter((v) => v.week.orders > 0).length,
        mrr: Math.round(total((v) => v.monthlyRevenue)),
        payingCount: venues.filter((v) => v.isPaying).length,
        usingWithoutPayingCount: venues.filter((v) => !v.isPaying && v.week.orders > 0).length,
      },
      attention: venues
        .flatMap((v) => v.issues.map((issue) => ({ organizationId: v.id, name: v.name, weekSales: v.week.sales, ...issue })))
        // Worst first, and within a severity the biggest venue first.
        .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.weekSales - a.weekSales),
      // Venues with something to show; sign-ups that never started only appear in the list above.
      venues: venues
        .filter((v) => v.lastOrderAt || v.isPaying)
        .map(({ issues: _issues, ...v }) => v)
        .sort((a, b) => b.week.sales - a.week.sales || a.name.localeCompare(b.name)),
    };
  }
}
