import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { assertNotBecomingInvoicingOnly } from '../../common/org-modules';
import { canHoldPin } from '../../common/pin';
import { demoOrgIds, liveOrgWhere, PLATFORM_DATA_START } from '../../common/platform-data';
import { PlanTier, SubscriptionStatus, OrgModule, UserRole, PosMode } from '@prisma/client';

@Injectable()
export class PlatformService {
  constructor(private prisma: PrismaService) {}

  private calculateMoMChange(current: number, previous: number): number {
    if (previous === 0) {
      return current > 0 ? 100 : 0;
    }
    return Number((((current - previous) / previous) * 100).toFixed(1));
  }

  async getDashboard(startDateStr?: string, endDateStr?: string) {
    const now = new Date();

    // Default current period: current calendar month
    let currentPeriodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    let currentPeriodEnd = new Date(now);

    // Default prior period: previous calendar month
    let priorPeriodStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    let priorPeriodEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    if (startDateStr && endDateStr) {
      currentPeriodStart = new Date(startDateStr);
      currentPeriodEnd = new Date(endDateStr);

      const durationMs = currentPeriodEnd.getTime() - currentPeriodStart.getTime();
      priorPeriodEnd = new Date(currentPeriodStart.getTime() - 1);
      priorPeriodStart = new Date(currentPeriodStart.getTime() - durationMs);
    }

    if (currentPeriodStart < PLATFORM_DATA_START) currentPeriodStart = PLATFORM_DATA_START;
    if (priorPeriodStart < PLATFORM_DATA_START) priorPeriodStart = PLATFORM_DATA_START;
    const sinceStart = { gte: PLATFORM_DATA_START };

    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    // Health metric boundaries
    const nextWeek = new Date(now);
    nextWeek.setDate(now.getDate() + 7);
    const nextMonth = new Date(now);
    nextMonth.setDate(now.getDate() + 30);
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(now.getDate() - 30);

    // Excludes the team's own internal/QA orgs (see Organization.isTestAccount) from every
    // platform-wide metric, so test data never pollutes real GMV/org-count/top-orgs numbers.
    const nonTestOrgWhere = liveOrgWhere(now);
    const nonTestOrgRelationWhere = { organization: nonTestOrgWhere };

    const [
      totalOrgs,
      newOrgsThisWeek,
      newOrgsThisMonth,
      activeOrgs,
      totalUsers,
      gmvResult,
      platformFeeResult,
      invoicesByStatus,
      recentSignups,
      topOrganizations,
      orgsByPlan,
      orgsByStatus,
      grandfatheredCount,
      subscriptionRevenueResult,
      lastMonthOrgs,
      currentMonthGmvResult,
      lastMonthGmvResult,
      currentMonthFeesResult,
      lastMonthFeesResult,
      currentMonthSubRevenueResult,
      lastMonthSubRevenueResult,
      // ── New health metrics ──
      trialsExpiringThisWeekList,
      trialsExpiringThisMonthCount,
      monthlyActiveTenantsCount,
      paidGmvResult,
      currentMonthPaidGmvResult,
      lastMonthPaidGmvResult,
      cancelledOrgsCount,
      orgsPlanStatusGroup,
      // Genuinely paying orgs — ACTIVE and not grandfathered (grandfathered orgs are
      // exempt from billing, so they shouldn't count as "paying" in revenue-facing metrics)
      nonGrandfatheredActivePayingCount,
      payingByPlanGroup,
    ] = await Promise.all([
      // Total organizations
      this.prisma.organization.count({ where: nonTestOrgWhere }),

      // New orgs this week
      this.prisma.organization.count({
        where: { ...nonTestOrgWhere, createdAt: { gte: startOfWeek } },
      }),

      // New orgs this month
      this.prisma.organization.count({
        where: { ...nonTestOrgWhere, createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd } },
      }),

      // Active orgs (have at least one invoice)
      this.prisma.organization.count({
        where: { ...nonTestOrgWhere, invoices: { some: { createdAt: sinceStart } } },
      }),

      // Total users
      this.prisma.user.count({ where: nonTestOrgRelationWhere }),

      // GMV - sum of invoice totals excluding draft/cancelled
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: {
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          deletedAt: null,
          createdAt: sinceStart,
          ...nonTestOrgRelationWhere,
        },
      }),

      // Platform fee revenue
      this.prisma.payment.aggregate({
        _sum: { platformFees: true },
        where: { createdAt: sinceStart, ...nonTestOrgRelationWhere },
      }),

      // Invoice count by status
      this.prisma.invoice.groupBy({
        by: ['status'],
        _count: { id: true },
        _sum: { total: true },
        where: { deletedAt: null, createdAt: sinceStart, ...nonTestOrgRelationWhere },
      }),

      // Recent 10 signups (organizations) with user/invoice counts
      this.prisma.organization.findMany({
        where: nonTestOrgWhere,
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          createdAt: true,
          planTier: true,
          subscriptionStatus: true,
          isGrandfathered: true,
          trialEndDate: true,
          _count: {
            select: { users: true, invoices: true },
          },
        },
      }),

      // Top 10 organizations by invoice volume (raw query to sort by SUM in DB)
      this.prisma.$queryRaw<
        Array<{
          id: string;
          name: string;
          slug: string;
          createdAt: Date;
          userCount: number;
          invoiceCount: number;
          volume: number;
          planTier: string;
          subscriptionStatus: string;
          isGrandfathered: boolean;
        }>
      >`
        -- Each side pre-aggregated in its own subquery before joining to organizations — joining
        -- users and invoices directly in one query fans out every invoice row once per user in
        -- that org, so SUM(i.total) would come out multiplied by the org's user count.
        SELECT
          o.id,
          o.name,
          o.slug,
          o.created_at AS "createdAt",
          o.plan_tier AS "planTier",
          o.subscription_status AS "subscriptionStatus",
          o.is_grandfathered AS "isGrandfathered",
          COALESCE(u.user_count, 0)::int AS "userCount",
          COALESCE(i.invoice_count, 0)::int AS "invoiceCount",
          COALESCE(i.volume, 0)::float8 AS volume
        FROM organizations o
        LEFT JOIN (
          SELECT organization_id, COUNT(*) AS user_count FROM users GROUP BY organization_id
        ) u ON u.organization_id = o.id
        LEFT JOIN (
          SELECT organization_id, COUNT(*) AS invoice_count, SUM(total) AS volume
          FROM invoices
          WHERE status = 'PAID' AND deleted_at IS NULL AND created_at >= ${PLATFORM_DATA_START}
          GROUP BY organization_id
        ) i ON i.organization_id = o.id
        WHERE o.is_test_account = false
          AND NOT (o.id = ANY(${demoOrgIds()}::text[]))
          AND (o.created_at >= ${PLATFORM_DATA_START} OR i.invoice_count > 0)
        ORDER BY volume DESC NULLS LAST
        LIMIT 10
      `,

      // Orgs grouped by plan tier
      this.prisma.organization.groupBy({
        by: ['planTier'],
        _count: { id: true },
        where: nonTestOrgWhere,
      }),

      // Orgs grouped by subscription status
      this.prisma.organization.groupBy({
        by: ['subscriptionStatus'],
        _count: { id: true },
        where: nonTestOrgWhere,
      }),

      // Count of grandfathered orgs
      this.prisma.organization.count({
        where: { isGrandfathered: true, ...nonTestOrgWhere },
      }),

      // Total subscription payment revenue
      this.prisma.subscriptionPayment.aggregate({
        _sum: { amount: true },
        where: { createdAt: sinceStart, ...nonTestOrgRelationWhere },
      }),

      // Last month organizations
      this.prisma.organization.count({
        where: { ...nonTestOrgWhere, createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd } },
      }),

      // Current month GMV
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: {
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          deletedAt: null,
          createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd },
          ...nonTestOrgRelationWhere,
        },
      }),

      // Last month GMV
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: {
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          deletedAt: null,
          createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd },
          ...nonTestOrgRelationWhere,
        },
      }),

      // Current month platform fees
      this.prisma.payment.aggregate({
        _sum: { platformFees: true },
        where: { createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd }, ...nonTestOrgRelationWhere },
      }),

      // Last month platform fees
      this.prisma.payment.aggregate({
        _sum: { platformFees: true },
        where: { createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd }, ...nonTestOrgRelationWhere },
      }),

      // Current month subscription payments (MRR proxy)
      this.prisma.subscriptionPayment.aggregate({
        _sum: { amount: true },
        where: { createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd }, ...nonTestOrgRelationWhere },
      }),

      // Last month subscription payments
      this.prisma.subscriptionPayment.aggregate({
        _sum: { amount: true },
        where: { createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd }, ...nonTestOrgRelationWhere },
      }),

      // ── Health metrics ──

      // Trials expiring this week (action list)
      this.prisma.organization.findMany({
        where: {
          ...nonTestOrgWhere,
          subscriptionStatus: 'TRIALING',
          trialEndDate: { gte: now, lte: nextWeek },
        },
        select: {
          id: true,
          name: true,
          slug: true,
          planTier: true,
          trialStartDate: true,
          trialEndDate: true,
          _count: { select: { users: true, invoices: true } },
        },
        orderBy: { trialEndDate: 'asc' },
      }),

      // Trials expiring this month (count for alert)
      this.prisma.organization.count({
        where: {
          ...nonTestOrgWhere,
          subscriptionStatus: 'TRIALING',
          trialEndDate: { gte: now, lte: nextMonth },
        },
      }),

      // Monthly Active Tenants — orgs with at least 1 invoice in the last 30 days
      this.prisma.organization.count({
        where: {
          ...nonTestOrgWhere,
          invoices: {
            some: {
              createdAt: { gte: thirtyDaysAgo },
              deletedAt: null,
            },
          },
        },
      }),

      // Collected GMV — PAID invoices only (all-time)
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: { status: 'PAID', deletedAt: null, createdAt: sinceStart, ...nonTestOrgRelationWhere },
      }),

      // Current month collected GMV
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: {
          status: 'PAID',
          deletedAt: null,
          createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd },
          ...nonTestOrgRelationWhere,
        },
      }),

      // Last month collected GMV
      this.prisma.invoice.aggregate({
        _sum: { total: true },
        where: {
          status: 'PAID',
          deletedAt: null,
          createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd },
          ...nonTestOrgRelationWhere,
        },
      }),

      // Churned orgs (CANCELLED + EXPIRED)
      this.prisma.organization.count({
        where: {
          ...nonTestOrgWhere,
          subscriptionStatus: { in: ['CANCELLED', 'EXPIRED'] },
        },
      }),

      // Joint plan and status grouping for detailed breakdown
      this.prisma.organization.groupBy({
        by: ['planTier', 'subscriptionStatus'],
        _count: { id: true },
        where: nonTestOrgWhere,
      }),

      // Genuinely paying orgs — ACTIVE and not grandfathered
      this.prisma.organization.count({
        where: { subscriptionStatus: 'ACTIVE', isGrandfathered: false, ...nonTestOrgWhere },
      }),

      // Same, grouped by plan tier, for the Plan Distribution "paying" sub-label
      this.prisma.organization.groupBy({
        by: ['planTier'],
        where: { subscriptionStatus: 'ACTIVE', isGrandfathered: false, ...nonTestOrgWhere },
        _count: { id: true },
      }),
    ]);

    // topOrganizations is already sorted by volume from the DB
    const topOrgsByVolume = topOrganizations.map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      userCount: org.userCount,
      invoiceCount: org.invoiceCount,
      volume: org.volume,
      createdAt: org.createdAt,
      planTier: org.planTier,
      subscriptionStatus: org.subscriptionStatus,
      isGrandfathered: org.isGrandfathered,
    }));

    // Process subscription breakdowns
    const byPlan = { FREE: 0, STARTER: 0, PRO: 0, BUSINESS: 0 };
    for (const item of orgsByPlan) {
      if (item.planTier in byPlan) {
        byPlan[item.planTier as keyof typeof byPlan] = item._count.id;
      }
    }

    // Genuinely paying orgs per plan (ACTIVE, excluding grandfathered) — for revenue-facing
    // "paying" labels, distinct from byPlanStatus[plan].ACTIVE which includes grandfathered orgs
    const payingByPlan = { FREE: 0, STARTER: 0, PRO: 0, BUSINESS: 0 };
    for (const item of payingByPlanGroup) {
      if (item.planTier in payingByPlan) {
        payingByPlan[item.planTier as keyof typeof payingByPlan] = item._count.id;
      }
    }

    const byStatus = { TRIALING: 0, ACTIVE: 0, CANCELLED: 0, EXPIRED: 0 };
    for (const item of orgsByStatus) {
      if (item.subscriptionStatus in byStatus) {
        byStatus[item.subscriptionStatus as keyof typeof byStatus] =
          item._count.id;
      }
    }

    const byPlanStatus: Record<string, { TRIALING: number; ACTIVE: number; CANCELLED: number; EXPIRED: number }> = {
      FREE: { TRIALING: 0, ACTIVE: 0, CANCELLED: 0, EXPIRED: 0 },
      STARTER: { TRIALING: 0, ACTIVE: 0, CANCELLED: 0, EXPIRED: 0 },
      PRO: { TRIALING: 0, ACTIVE: 0, CANCELLED: 0, EXPIRED: 0 },
      BUSINESS: { TRIALING: 0, ACTIVE: 0, CANCELLED: 0, EXPIRED: 0 },
    };

    for (const item of orgsPlanStatusGroup) {
      const plan = item.planTier;
      const status = item.subscriptionStatus;
      if (plan in byPlanStatus && status in byPlanStatus[plan as keyof typeof byPlanStatus]) {
        byPlanStatus[plan as keyof typeof byPlanStatus][status as 'TRIALING' | 'ACTIVE' | 'CANCELLED' | 'EXPIRED'] = item._count.id;
      }
    }

    // Process invoice status breakdown
    const invoiceStatusBreakdown = invoicesByStatus.reduce(
      (acc, item) => {
        acc[item.status] = {
          count: item._count.id,
          total: Number(item._sum.total) || 0,
        };
        return acc;
      },
      {} as Record<string, { count: number; total: number }>,
    );

    const orgsMoMChange = this.calculateMoMChange(newOrgsThisMonth, lastMonthOrgs);

    const curMonthGmv = Number(currentMonthGmvResult._sum.total) || 0;
    const prevMonthGmv = Number(lastMonthGmvResult._sum.total) || 0;
    const gmvMoMChange = this.calculateMoMChange(curMonthGmv, prevMonthGmv);

    const curMonthFees = Number(currentMonthFeesResult._sum.platformFees) || 0;
    const prevMonthFees = Number(lastMonthFeesResult._sum.platformFees) || 0;
    const feesMoMChange = this.calculateMoMChange(curMonthFees, prevMonthFees);

    const curMonthSubs = Number(currentMonthSubRevenueResult._sum.amount) || 0;
    const prevMonthSubs = Number(lastMonthSubRevenueResult._sum.amount) || 0;
    const subsMoMChange = this.calculateMoMChange(curMonthSubs, prevMonthSubs);

    // Health metric computations
    // Excludes grandfathered orgs — they're exempt from billing, so shouldn't count as "paying"
    const activePayingOrgs = nonGrandfatheredActivePayingCount;
    const trialConversionRate = totalOrgs > 0
      ? Number(((activePayingOrgs / totalOrgs) * 100).toFixed(1))
      : 0;

    const monthlyActiveTenantsRate = totalOrgs > 0
      ? Number(((monthlyActiveTenantsCount / totalOrgs) * 100).toFixed(1))
      : 0;

    const collectedGmv = Number(paidGmvResult._sum.total) || 0;
    const curMonthCollectedGmv = Number(currentMonthPaidGmvResult._sum.total) || 0;
    const prevMonthCollectedGmv = Number(lastMonthPaidGmvResult._sum.total) || 0;
    const collectedGmvChangePct = this.calculateMoMChange(curMonthCollectedGmv, prevMonthCollectedGmv);

    // Calculate last 6 months trends
    const trendMonths: Array<{ start: Date; end: Date; label: string }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
      const label = d.toLocaleString('en-US', { month: 'short' });
      if (end < PLATFORM_DATA_START) continue;
      trendMonths.push({ start: start < PLATFORM_DATA_START ? PLATFORM_DATA_START : start, end, label });
    }

    const trendDataPromises = trendMonths.map(async (m) => {
      const [mrrAgg, gmvAgg, payingCount, trialingCount] = await Promise.all([
        this.prisma.subscriptionPayment.aggregate({
          _sum: { amount: true },
          where: { createdAt: { gte: m.start, lte: m.end }, ...nonTestOrgRelationWhere },
        }),
        this.prisma.invoice.aggregate({
          _sum: { total: true },
          where: {
            status: 'PAID',
            deletedAt: null,
            createdAt: { gte: m.start, lte: m.end },
            ...nonTestOrgRelationWhere,
          },
        }),
        this.prisma.organization.count({
          where: {
            ...nonTestOrgWhere,
            createdAt: { lte: m.end },
            planTier: { in: ['STARTER', 'PRO', 'BUSINESS'] },
            subscriptionStatus: 'ACTIVE',
          },
        }),
        this.prisma.organization.count({
          where: {
            ...nonTestOrgWhere,
            createdAt: { lte: m.end },
            subscriptionStatus: 'TRIALING',
          },
        }),
      ]);

      return {
        month: m.label,
        mrr: Number(mrrAgg._sum.amount) || 0,
        collectedGmv: Number(gmvAgg._sum.total) || 0,
        payingTenants: payingCount,
        trialingTenants: trialingCount,
      };
    });

    const trends = await Promise.all(trendDataPromises);

    return {
      organizations: {
        total: totalOrgs,
        newThisWeek: newOrgsThisWeek,
        newThisMonth: newOrgsThisMonth,
        active: activeOrgs,
        inactive: totalOrgs - activeOrgs,
        lastMonth: lastMonthOrgs,
        changePct: orgsMoMChange,
      },
      users: {
        total: totalUsers,
      },
      revenue: {
        gmv: Number(gmvResult._sum.total) || 0,
        gmvCurrentMonth: curMonthGmv,
        gmvPreviousMonth: prevMonthGmv,
        gmvChangePct: gmvMoMChange,
        platformFees: Number(platformFeeResult._sum.platformFees) || 0,
        platformFeesCurrentMonth: curMonthFees,
        platformFeesPreviousMonth: prevMonthFees,
        platformFeesChangePct: feesMoMChange,
      },
      invoices: invoiceStatusBreakdown,
      subscriptions: {
        byPlan,
        payingByPlan,
        byStatus,
        byPlanStatus,
        grandfathered: grandfatheredCount,
        revenue: Number(subscriptionRevenueResult._sum.amount) || 0,
        revenueCurrentMonth: curMonthSubs,
        revenuePreviousMonth: prevMonthSubs,
        revenueChangePct: subsMoMChange,
      },
      health: {
        trialConversionRate,
        monthlyActiveTenants: monthlyActiveTenantsCount,
        monthlyActiveTenantsRate,
        trialsExpiringThisWeek: trialsExpiringThisWeekList.length,
        trialsExpiringThisMonth: trialsExpiringThisMonthCount,
        churnedOrgs: cancelledOrgsCount,
        collectedGmv,
        collectedGmvCurrentMonth: curMonthCollectedGmv,
        collectedGmvPreviousMonth: prevMonthCollectedGmv,
        collectedGmvChangePct,
        trialsExpiringSoon: trialsExpiringThisWeekList.map((org) => {
          const daysRemaining = org.trialEndDate
            ? Math.floor((new Date(org.trialEndDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
            : null;
          return {
            id: org.id,
            name: org.name,
            slug: org.slug,
            planTier: org.planTier,
            trialEndDate: org.trialEndDate,
            daysRemaining,
            userCount: org._count.users,
            invoiceCount: org._count.invoices,
          };
        }),
      },
      recentSignups: recentSignups.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        userCount: org._count.users,
        invoiceCount: org._count.invoices,
        createdAt: org.createdAt,
        planTier: org.planTier,
        subscriptionStatus: org.subscriptionStatus,
        isGrandfathered: org.isGrandfathered,
        trialEndDate: org.trialEndDate,
      })),
      topOrganizations: topOrgsByVolume,
      trends,
    };
  }

  /**
   * POS-side counterpart to getDashboard() — same shape (revenue, orders, health, top orgs,
   * trends), but scoped to Order/Printer/RestaurantTable instead of Invoice, and to
   * POS/BOTH orgs only. Deliberately does NOT repeat plan/subscription-status breakdowns
   * (trialing, churn, MRR) — those are platform-wide and already covered by getDashboard();
   * duplicating them per-module would double-count the same subscription.
   */
  async getPosDashboard(startDateStr?: string, endDateStr?: string) {
    const now = new Date();

    // Every POS platform-admin figure is scoped to start no earlier than this — mainly to keep
    // pre-launch/seed/test activity out of the headline numbers. Applied both to the previously
    // unbounded all-time aggregates below and as a floor on any requested/default period.
    const STATS_CUTOFF = PLATFORM_DATA_START;

    let currentPeriodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    let currentPeriodEnd = new Date(now);
    let priorPeriodStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    let priorPeriodEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    if (startDateStr && endDateStr) {
      currentPeriodStart = new Date(startDateStr);
      currentPeriodEnd = new Date(endDateStr);
      const durationMs = currentPeriodEnd.getTime() - currentPeriodStart.getTime();
      priorPeriodEnd = new Date(currentPeriodStart.getTime() - 1);
      priorPeriodStart = new Date(currentPeriodStart.getTime() - durationMs);
    }

    if (currentPeriodStart < STATS_CUTOFF) currentPeriodStart = STATS_CUTOFF;
    if (priorPeriodStart < STATS_CUTOFF) priorPeriodStart = STATS_CUTOFF;

    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    startOfWeek.setHours(0, 0, 0, 0);
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(now.getDate() - 30);

    // Leaves out test and demo accounts, and orgs not seen since operations started.
    const posOrgWhere = { ...liveOrgWhere(now), enabledModules: { in: [OrgModule.POS, OrgModule.BOTH] } };
    // MERGED orders are emptied into another order, so counting them would double-count that sale.
    const nonCancelledOrderWhere = { status: { notIn: ['CANCELLED' as const, 'MERGED' as const] } };

    const [
      totalPosOrgs,
      newPosOrgsThisWeek,
      newPosOrgsThisMonth,
      lastMonthPosOrgs,
      activePosOrgs,
      gmvResult,
      currentMonthGmvResult,
      lastMonthGmvResult,
      collectedGmvResult,
      currentMonthCollectedGmvResult,
      lastMonthCollectedGmvResult,
      ordersByStatus,
      ordersBySource,
      monthlyActiveTenantsCount,
      printerAdoptionCount,
      tableAdoptionCount,
      recentSignups,
      topOrganizations,
      avgFulfillmentResult,
      payingByPlanRows,
    ] = await Promise.all([
      this.prisma.organization.count({ where: posOrgWhere }),

      this.prisma.organization.count({
        where: { ...posOrgWhere, createdAt: { gte: startOfWeek } },
      }),

      this.prisma.organization.count({
        where: { ...posOrgWhere, createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd } },
      }),

      this.prisma.organization.count({
        where: { ...posOrgWhere, createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd } },
      }),

      // Active POS orgs — placed at least one order, ever (mirrors invoicing's "has ≥1 invoice")
      this.prisma.organization.count({
        where: { ...posOrgWhere, orders: { some: { createdAt: { gte: STATS_CUTOFF } } } },
      }),

      // GMV — all non-cancelled order totals (an order can be CLOSED_UNPAID and still count as
      // volume moving through the org, same as invoicing counts SENT/OVERDUE invoices)
      this.prisma.order.aggregate({
        _sum: { total: true },
        where: { ...nonCancelledOrderWhere, organization: posOrgWhere, createdAt: { gte: STATS_CUTOFF } },
      }),

      this.prisma.order.aggregate({
        _sum: { total: true },
        where: {
          ...nonCancelledOrderWhere,
          organization: posOrgWhere,
          createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd },
        },
      }),

      this.prisma.order.aggregate({
        _sum: { total: true },
        where: {
          ...nonCancelledOrderWhere,
          organization: posOrgWhere,
          createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd },
        },
      }),

      // Collected GMV — CLOSED_PAID only (cash actually taken), mirrors invoicing's "PAID invoices"
      this.prisma.order.aggregate({
        _sum: { total: true },
        where: { status: 'CLOSED_PAID', organization: posOrgWhere, createdAt: { gte: STATS_CUTOFF } },
      }),

      this.prisma.order.aggregate({
        _sum: { total: true },
        where: {
          status: 'CLOSED_PAID',
          organization: posOrgWhere,
          createdAt: { gte: currentPeriodStart, lte: currentPeriodEnd },
        },
      }),

      this.prisma.order.aggregate({
        _sum: { total: true },
        where: {
          status: 'CLOSED_PAID',
          organization: posOrgWhere,
          createdAt: { gte: priorPeriodStart, lte: priorPeriodEnd },
        },
      }),

      this.prisma.order.groupBy({
        by: ['status'],
        _count: { id: true },
        _sum: { total: true },
        where: { organization: posOrgWhere, createdAt: { gte: STATS_CUTOFF } },
      }),

      this.prisma.order.groupBy({
        by: ['source'],
        _count: { id: true },
        where: { organization: posOrgWhere, createdAt: { gte: STATS_CUTOFF } },
      }),

      // Monthly Active Tenants — POS orgs with at least 1 order in the last 30 days
      this.prisma.organization.count({
        where: { ...posOrgWhere, orders: { some: { createdAt: { gte: thirtyDaysAgo } } } },
      }),

      // Adoption: has the org actually set up a printer / a table, or just flipped the module on?
      this.prisma.organization.count({
        where: { ...posOrgWhere, printers: { some: { isActive: true } } },
      }),

      this.prisma.organization.count({
        where: { ...posOrgWhere, restaurantTables: { some: {} } },
      }),

      this.prisma.organization.findMany({
        where: posOrgWhere,
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          createdAt: true,
          planTier: true,
          subscriptionStatus: true,
          isGrandfathered: true,
          _count: { select: { users: true, orders: true } },
        },
      }),

      // Top 10 POS orgs by collected (CLOSED_PAID) order volume
      this.prisma.$queryRaw<
        Array<{
          id: string;
          name: string;
          slug: string;
          createdAt: Date;
          userCount: number;
          orderCount: number;
          volume: number;
          planTier: string;
          subscriptionStatus: string;
          isGrandfathered: boolean;
        }>
      >`
        -- Each side pre-aggregated in its own subquery before joining to organizations — joining
        -- users and orders directly in one query (as this used to) fans out every order row once
        -- per user in that org, so SUM(ord.total) came out multiplied by the org's user count.
        SELECT
          o.id,
          o.name,
          o.slug,
          o.created_at AS "createdAt",
          o.plan_tier AS "planTier",
          o.subscription_status AS "subscriptionStatus",
          o.is_grandfathered AS "isGrandfathered",
          COALESCE(u.user_count, 0)::int AS "userCount",
          COALESCE(ord.order_count, 0)::int AS "orderCount",
          COALESCE(ord.volume, 0)::float8 AS volume
        FROM organizations o
        LEFT JOIN (
          SELECT organization_id, COUNT(*) AS user_count FROM users GROUP BY organization_id
        ) u ON u.organization_id = o.id
        LEFT JOIN (
          SELECT organization_id, COUNT(*) AS order_count, SUM(total) AS volume
          FROM orders
          WHERE status = 'CLOSED_PAID' AND created_at >= ${STATS_CUTOFF}
          GROUP BY organization_id
        ) ord ON ord.organization_id = o.id
        WHERE o.enabled_modules IN ('POS', 'BOTH') AND o.is_test_account = false
          AND NOT (o.id = ANY(${demoOrgIds()}::text[]))
          AND (o.created_at >= ${STATS_CUTOFF} OR ord.order_count > 0)
        ORDER BY volume DESC NULLS LAST
        LIMIT 10
      `,

      // Average time from order placed to order closed+paid this month, in minutes — a proxy
      // for how smoothly an org's floor/kitchen is actually running.
      this.prisma.$queryRaw<Array<{ avgMinutes: number | null }>>`
        SELECT AVG(EXTRACT(EPOCH FROM (ord.closed_at - ord.created_at)) / 60)::float8 AS "avgMinutes"
        FROM orders ord
        JOIN organizations o ON o.id = ord.organization_id
        WHERE ord.status = 'CLOSED_PAID'
          AND ord.closed_at IS NOT NULL
          AND o.enabled_modules IN ('POS', 'BOTH')
          AND o.is_test_account = false
          AND NOT (o.id = ANY(${demoOrgIds()}::text[]))
          AND ord.created_at >= ${currentPeriodStart}
          AND ord.created_at <= ${currentPeriodEnd}
      `,

      // Customers actually on a paid plan: an ACTIVE paid subscription that hasn't run out, excluding
      // grandfathered orgs (given access, not paying) and the team's own test accounts (in posOrgWhere).
      this.prisma.organization.groupBy({
        by: ['planTier'],
        where: {
          ...posOrgWhere,
          isGrandfathered: false,
          subscriptionStatus: 'ACTIVE',
          planTier: { in: ['STARTER', 'PRO', 'BUSINESS'] },
          subscriptionEndDate: { gt: now },
        },
        _count: { id: true },
      }),
    ]);

    const orgsMoMChange = this.calculateMoMChange(newPosOrgsThisMonth, lastMonthPosOrgs);

    const curMonthGmv = Number(currentMonthGmvResult._sum.total) || 0;
    const prevMonthGmv = Number(lastMonthGmvResult._sum.total) || 0;
    const gmvMoMChange = this.calculateMoMChange(curMonthGmv, prevMonthGmv);

    const curMonthCollectedGmv = Number(currentMonthCollectedGmvResult._sum.total) || 0;
    const prevMonthCollectedGmv = Number(lastMonthCollectedGmvResult._sum.total) || 0;
    const collectedGmvChangePct = this.calculateMoMChange(curMonthCollectedGmv, prevMonthCollectedGmv);

    const monthlyActiveTenantsRate =
      totalPosOrgs > 0 ? Number(((monthlyActiveTenantsCount / totalPosOrgs) * 100).toFixed(1)) : 0;
    const printerAdoptionRate =
      totalPosOrgs > 0 ? Number(((printerAdoptionCount / totalPosOrgs) * 100).toFixed(1)) : 0;
    const tableAdoptionRate =
      totalPosOrgs > 0 ? Number(((tableAdoptionCount / totalPosOrgs) * 100).toFixed(1)) : 0;

    const orderStatusBreakdown = ordersByStatus.reduce(
      (acc, item) => {
        acc[item.status] = { count: item._count.id, total: Number(item._sum.total) || 0 };
        return acc;
      },
      {} as Record<string, { count: number; total: number }>,
    );

    const orderSourceBreakdown = ordersBySource.reduce(
      (acc, item) => {
        acc[item.source] = item._count.id;
        return acc;
      },
      {} as Record<string, number>,
    );

    const trendMonths: Array<{ start: Date; end: Date; label: string }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const start = new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
      if (end < PLATFORM_DATA_START) continue;
      trendMonths.push({
        start: start < PLATFORM_DATA_START ? PLATFORM_DATA_START : start,
        end,
        label: d.toLocaleString('en-US', { month: 'short' }),
      });
    }

    const trends = await Promise.all(
      trendMonths.map(async (m) => {
        const [collectedGmvAgg, orderCountResult, activeTenantsCount] = await Promise.all([
          this.prisma.order.aggregate({
            _sum: { total: true },
            where: { status: 'CLOSED_PAID', organization: posOrgWhere, createdAt: { gte: m.start, lte: m.end } },
          }),
          this.prisma.order.count({
            where: { organization: posOrgWhere, createdAt: { gte: m.start, lte: m.end } },
          }),
          this.prisma.organization.count({
            where: { ...posOrgWhere, orders: { some: { createdAt: { gte: m.start, lte: m.end } } } },
          }),
        ]);

        return {
          month: m.label,
          collectedGmv: Number(collectedGmvAgg._sum.total) || 0,
          orderCount: orderCountResult,
          activeTenants: activeTenantsCount,
        };
      }),
    );

    return {
      organizations: {
        total: totalPosOrgs,
        newThisWeek: newPosOrgsThisWeek,
        newThisMonth: newPosOrgsThisMonth,
        active: activePosOrgs,
        inactive: totalPosOrgs - activePosOrgs,
        paying: {
          total: payingByPlanRows.reduce((sum, r) => sum + r._count.id, 0),
          byPlan: {
            STARTER: payingByPlanRows.find((r) => r.planTier === 'STARTER')?._count.id ?? 0,
            PRO: payingByPlanRows.find((r) => r.planTier === 'PRO')?._count.id ?? 0,
            BUSINESS: payingByPlanRows.find((r) => r.planTier === 'BUSINESS')?._count.id ?? 0,
          },
        },
        lastMonth: lastMonthPosOrgs,
        changePct: orgsMoMChange,
      },
      revenue: {
        gmv: Number(gmvResult._sum.total) || 0,
        gmvCurrentMonth: curMonthGmv,
        gmvPreviousMonth: prevMonthGmv,
        gmvChangePct: gmvMoMChange,
        collectedGmv: Number(collectedGmvResult._sum.total) || 0,
        collectedGmvCurrentMonth: curMonthCollectedGmv,
        collectedGmvPreviousMonth: prevMonthCollectedGmv,
        collectedGmvChangePct,
      },
      orders: {
        byStatus: orderStatusBreakdown,
        bySource: orderSourceBreakdown,
      },
      health: {
        monthlyActiveTenants: monthlyActiveTenantsCount,
        monthlyActiveTenantsRate,
        printerAdoption: printerAdoptionCount,
        printerAdoptionRate,
        tableAdoption: tableAdoptionCount,
        tableAdoptionRate,
        avgFulfillmentMinutes: Number(avgFulfillmentResult[0]?.avgMinutes) || 0,
      },
      recentSignups: recentSignups.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        userCount: org._count.users,
        orderCount: org._count.orders,
        createdAt: org.createdAt,
        planTier: org.planTier,
        subscriptionStatus: org.subscriptionStatus,
        isGrandfathered: org.isGrandfathered,
      })),
      topOrganizations: topOrganizations.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        userCount: org.userCount,
        orderCount: org.orderCount,
        volume: org.volume,
        createdAt: org.createdAt,
        planTier: org.planTier,
        subscriptionStatus: org.subscriptionStatus,
        isGrandfathered: org.isGrandfathered,
      })),
      trends,
    };
  }

  /**
   * New orders per POS organization per calendar day (Africa/Lagos), for watching usage move day to
   * day. The last entry in `days` is today, so its counts are still filling up. Cancelled and merged
   * orders don't count, and neither do test accounts or the self-seeding demo orgs (DEMO_ORG_IDS).
   * Orgs with an order in the last 30 days are listed even if every day shown is zero, so one that
   * stops using the POS stays visible instead of dropping off.
   */
  async getDailyOrders(daysParam?: string) {
    const days = Math.min(Math.max(Math.floor(Number(daysParam)) || 14, 8), 90);
    const lookbackDays = Math.max(days, 30);
    const dayMs = 24 * 60 * 60 * 1000;

    // Lagos is UTC+1 all year (no daylight saving), so a fixed offset is safe.
    const lagosOffsetMs = 60 * 60 * 1000;
    const todayStartMs = Math.floor((Date.now() + lagosOffsetMs) / dayMs) * dayMs - lagosOffsetMs;
    const dayKey = (daysAgo: number) =>
      new Date(todayStartMs + lagosOffsetMs - daysAgo * dayMs).toISOString().slice(0, 10);
    const dayKeys = Array.from({ length: days }, (_, i) => dayKey(days - 1 - i));
    const since = new Date(
      Math.max(todayStartMs - (lookbackDays - 1) * dayMs, PLATFORM_DATA_START.getTime()),
    );

    const orgs = await this.prisma.organization.findMany({
      where: {
        enabledModules: { in: [OrgModule.POS, OrgModule.BOTH] },
        isTestAccount: false,
        id: { notIn: demoOrgIds() },
      },
      select: { id: true, name: true },
    });
    const orgIds = orgs.map((o) => o.id);

    const rows = orgIds.length
      ? await this.prisma.$queryRaw<Array<{ organizationId: string; day: string; orderCount: number }>>`
          SELECT organization_id AS "organizationId",
                 to_char((created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD') AS day,
                 COUNT(*)::int AS "orderCount"
          FROM orders
          WHERE organization_id = ANY(${orgIds}::text[])
            -- created_at holds UTC with no zone; convert the bound to match, whatever the session's zone.
            AND created_at >= (${since}::timestamptz AT TIME ZONE 'UTC')
            AND status NOT IN ('CANCELLED', 'MERGED')
          GROUP BY 1, 2`
      : [];

    const countsByOrg = new Map<string, Map<string, number>>();
    for (const row of rows) {
      const byDay = countsByOrg.get(row.organizationId) ?? new Map<string, number>();
      byDay.set(row.day, row.orderCount);
      countsByOrg.set(row.organizationId, byDay);
    }

    const organizations = orgs
      .filter((org) => countsByOrg.has(org.id))
      .map((org) => ({
        id: org.id,
        name: org.name,
        counts: dayKeys.map((day) => countsByOrg.get(org.id)?.get(day) ?? 0),
      }));

    return {
      days: dayKeys,
      totals: dayKeys.map((_, i) => organizations.reduce((sum, org) => sum + org.counts[i], 0)),
      organizations,
    };
  }

  async getOrganizations(query: {
    search?: string;
    planTier?: PlanTier;
    subscriptionStatus?: SubscriptionStatus;
    isGrandfathered?: boolean | string;
    sort?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 20;
    const skip = (page - 1) * limit;
    const now = new Date();

    const where: any = {};

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { slug: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.planTier) {
      where.planTier = query.planTier;
    }

    if (query.subscriptionStatus) {
      where.subscriptionStatus = query.subscriptionStatus;
    }

    if (query.isGrandfathered !== undefined) {
      where.isGrandfathered = query.isGrandfathered === 'true' || query.isGrandfathered === true;
    }

    // "Last active" is derived (latest order / invoice), so it can't be a plain orderBy.
    // Rank every matching org first, then fetch only the requested page's rows.
    let pageIds: string[] | null = null;
    let rankedTotal = 0;
    if (query.sort === 'lastActive') {
      const matching = await this.prisma.organization.findMany({
        where,
        select: { id: true, createdAt: true },
      });
      rankedTotal = matching.length;
      const ids = matching.map((o) => o.id);
      const activity = ids.length
        ? await this.prisma.$queryRaw<{ organization_id: string; last_active: Date | null }[]>`
            SELECT o.id AS organization_id,
                   GREATEST(
                     (SELECT MAX(ord.created_at) FROM orders ord WHERE ord.organization_id = o.id),
                     (SELECT MAX(inv.created_at) FROM invoices inv WHERE inv.organization_id = o.id AND inv.deleted_at IS NULL)
                   ) AS last_active
            FROM organizations o
            WHERE o.id = ANY(${ids}::text[])`
        : [];
      const lastActiveById = new Map(activity.map((a) => [a.organization_id, a.last_active?.getTime() ?? 0]));
      pageIds = matching
        .sort(
          (a, b) =>
            (lastActiveById.get(b.id) ?? 0) - (lastActiveById.get(a.id) ?? 0) ||
            b.createdAt.getTime() - a.createdAt.getTime(),
        )
        .slice(skip, skip + limit)
        .map((o) => o.id);
    }

    const [fetched, countResult] = await Promise.all([
      this.prisma.organization.findMany({
        where: pageIds ? { id: { in: pageIds } } : where,
        ...(pageIds ? {} : { skip, take: limit }),
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          email: true,
          phone: true,
          planTier: true,
          subscriptionStatus: true,
          isGrandfathered: true,
          isTestAccount: true,
          isAccountingFeedEnabled: true,
          platformFeePercent: true,
          enabledModules: true,
          posMode: true,
          trialStartDate: true,
          trialEndDate: true,
          subscriptionStartDate: true,
          createdAt: true,
          _count: {
            select: {
              users: true,
              invoices: true,
              orders: true,
            },
          },
          // Latest invoice and latest order — the later of the two is "last active"
          // (POS-only orgs create orders, never invoices)
          orders: {
            select: { createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
          invoices: {
            select: { createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 1,
            where: { deletedAt: null },
          },
        },
      }),
      pageIds ? Promise.resolve(rankedTotal) : this.prisma.organization.count({ where }),
    ]);
    const total = countResult;
    const items = pageIds
      ? pageIds.map((id) => fetched.find((o) => o.id === id)!).filter(Boolean)
      : fetched;

    const formattedItems = items.map((org) => {
      const daysInTrial = org.trialStartDate
        ? Math.floor((now.getTime() - new Date(org.trialStartDate).getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const trialDaysRemaining = org.trialEndDate
        ? Math.floor((new Date(org.trialEndDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const lastInvoiceAt = org.invoices[0]?.createdAt ?? null;
      const lastOrderAt = org.orders[0]?.createdAt ?? null;
      const lastActiveAt =
        lastInvoiceAt && lastOrderAt
          ? lastInvoiceAt > lastOrderAt ? lastInvoiceAt : lastOrderAt
          : lastInvoiceAt ?? lastOrderAt;

      return {
        ...org,
        invoices: undefined, // strip the raw relation from response
        orders: undefined,
        userCount: org._count.users,
        invoiceCount: org._count.invoices,
        orderCount: org._count.orders,
        platformFeePercent: Number(org.platformFeePercent),
        daysInTrial,
        trialDaysRemaining,
        lastInvoiceAt,
        lastActiveAt,
      };
    });

    return {
      items: formattedItems,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getOrganizationDetails(id: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            users: true,
            invoices: true,
            clients: true,
            payments: true,
          },
        },
        users: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            roles: true,
            isActive: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!org) {
      return null;
    }

    // Get aggregate financial info for this org
    const invoiceAggregation = await this.prisma.invoice.aggregate({
      _sum: { total: true },
      where: {
        organizationId: id,
        status: { notIn: ['DRAFT', 'CANCELLED'] },
        deletedAt: null,
      },
    });

    const paymentAggregation = await this.prisma.payment.aggregate({
      _sum: { amount: true },
      where: {
        organizationId: id,
      },
    });

    return {
      ...org,
      platformFeePercent: Number(org.platformFeePercent),
      userCount: org._count.users,
      invoiceCount: org._count.invoices,
      clientCount: org._count.clients,
      paymentCount: org._count.payments,
      totalGmv: Number(invoiceAggregation._sum.total) || 0,
      totalPayments: Number(paymentAggregation._sum.amount) || 0,
    };
  }

  async updateOrganization(id: string, data: {
    planTier?: PlanTier;
    subscriptionStatus?: SubscriptionStatus;
    isGrandfathered?: boolean;
    platformFeePercent?: number;
    enabledModules?: OrgModule;
    isTestAccount?: boolean;
    isAccountingFeedEnabled?: boolean;
    posMode?: PosMode;
  }) {
    const updateData: any = {};

    if (data.planTier !== undefined) {
      updateData.planTier = data.planTier;
    }

    if (data.subscriptionStatus !== undefined) {
      updateData.subscriptionStatus = data.subscriptionStatus;
    }

    if (data.isGrandfathered !== undefined) {
      updateData.isGrandfathered = data.isGrandfathered;
    }

    if (data.platformFeePercent !== undefined) {
      updateData.platformFeePercent = data.platformFeePercent;
    }

    if (data.enabledModules !== undefined) {
      const current = await this.prisma.organization.findUnique({ where: { id }, select: { enabledModules: true } });
      assertNotBecomingInvoicingOnly(current?.enabledModules, data.enabledModules);
      updateData.enabledModules = data.enabledModules;
    }

    if (data.isTestAccount !== undefined) {
      updateData.isTestAccount = data.isTestAccount;
    }

    if (data.isAccountingFeedEnabled !== undefined) {
      updateData.isAccountingFeedEnabled = data.isAccountingFeedEnabled;
    }

    if (data.posMode !== undefined) {
      updateData.posMode = data.posMode;
    }

    const updated = await this.prisma.organization.update({
      where: { id },
      data: updateData,
    });

    return {
      ...updated,
      platformFeePercent: Number(updated.platformFeePercent),
    };
  }

  /**
   * Extends (or shortens, for negative `days`) an org's trial by the given number of days.
   * Extends from the existing trialEndDate if the trial hasn't lapsed yet, otherwise from now,
   * so a customer who's already past their trial end gets a fresh N-day window instead of
   * having the days added to a date already in the past.
   */
  async extendTrial(id: string, days: number) {
    const org = await this.prisma.organization.findUnique({ where: { id } });
    if (!org) {
      throw new NotFoundException('Organization not found');
    }

    const base = org.trialEndDate && org.trialEndDate.getTime() > Date.now()
      ? org.trialEndDate
      : new Date();
    const newTrialEndDate = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
    const reactivating = newTrialEndDate.getTime() > Date.now();

    const PLAN_HIERARCHY: Record<PlanTier, number> = { FREE: 0, STARTER: 1, PRO: 2, BUSINESS: 3 };

    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        trialEndDate: newTrialEndDate,
        trialStartDate: org.trialStartDate ?? new Date(),
        subscriptionStatus: reactivating ? 'TRIALING' : org.subscriptionStatus,
        // A trial org is meant to carry PRO access for its duration (see auth.service.ts
        // signup flow). If planTier had been dropped to FREE/STARTER by an earlier expiry,
        // restore PRO so the trial actually unlocks Pro-gated features again.
        planTier: reactivating && PLAN_HIERARCHY[org.planTier] < PLAN_HIERARCHY.PRO ? 'PRO' : org.planTier,
      },
    });

    return {
      ...updated,
      platformFeePercent: Number(updated.platformFeePercent),
    };
  }

  /**
   * Vendor subaccounts stuck in PENDING/FAILED across all organizations — Paystack has no
   * webhook or API field for when a new subaccount clears its first-payout review, so this
   * is the queue platform staff work through manually after checking the Paystack dashboard.
   */
  async getPendingVendorPayouts() {
    const vendors = await this.prisma.vendor.findMany({
      where: { paystackSubaccountStatus: { in: ['PENDING', 'FAILED'] } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        bankName: true,
        bankAccountNumber: true,
        paystackSubaccountCode: true,
        paystackSubaccountStatus: true,
        createdAt: true,
        organization: { select: { id: true, name: true, slug: true } },
      },
    });

    return vendors;
  }

  /**
   * Marks a vendor's subaccount ACTIVE after platform staff have manually verified it in
   * the Paystack Dashboard. Note Paystack's own confirmed behavior: payouts only resume
   * "starting the next day" after verification, even once this is marked active here.
   */
  async activateVendorPayout(vendorId: string) {
    const vendor = await this.prisma.vendor.findUnique({ where: { id: vendorId } });

    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }

    if (!vendor.paystackSubaccountCode) {
      throw new BadRequestException('Vendor has no Paystack subaccount to activate');
    }

    return this.prisma.vendor.update({
      where: { id: vendorId },
      data: { paystackSubaccountStatus: 'ACTIVE' },
    });
  }

  /**
   * Looks up a user by exact email across all organizations, for platform admins who know
   * a user's email but not their id/org (the regular users module only searches within the
   * caller's own org).
   */
  async findUserByEmail(email: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        organizationId: true,
        roles: true,
        organization: { select: { id: true, name: true, slug: true } },
        organizationMemberships: {
          select: {
            organizationId: true,
            roles: true,
            isDefault: true,
            organization: { select: { id: true, name: true, slug: true } },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // The primary org always comes from the User row: its roles are the ones the JWT and the Users
    // page use there, and users created after the 2026-10-09 backfill have no membership row for it.
    const { roles: primaryRoles, organizationMemberships, ...rest } = user;
    return {
      ...rest,
      organizationMemberships: [
        { organizationId: user.organizationId, roles: primaryRoles, isDefault: true, organization: user.organization },
        ...organizationMemberships
          .filter((m) => m.organizationId !== user.organizationId)
          .map((m) => ({ ...m, isDefault: false })),
      ],
    };
  }

  /**
   * Sets the full list of roles a user holds in one organization. For their primary org that's
   * the User row itself (and the backfilled membership row, kept in step); for any other org it's
   * the membership row. A PIN the new roles can't hold is cleared, as the Users page does.
   */
  async updateMembershipRoles(userId: string, organizationId: string, roles: UserRole[]) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    if (organizationId === user.organizationId) {
      await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: userId },
          data: { roles, ...(!canHoldPin(roles) && { pinHash: null, pinSetAt: null }) },
        }),
        this.prisma.userOrganization.updateMany({ where: { userId, organizationId }, data: { roles } }),
      ]);
    } else {
      const result = await this.prisma.userOrganization.updateMany({
        where: { userId, organizationId },
        data: { roles, ...(!canHoldPin(roles) && { pinHash: null, pinSetAt: null }) },
      });
      if (result.count === 0) {
        throw new NotFoundException(`${user.firstName} isn't a member of ${organization.name}`);
      }
    }

    return {
      organizationId,
      organizationName: organization.name,
      roles,
      isDefault: organizationId === user.organizationId,
    };
  }

  /**
   * Takes a user out of an organization they were granted access to (the opposite of
   * grantOrganizationAccess). Their primary org is not a membership: it is where the account
   * lives, so it can't be removed here. The token check looks the membership up on every request,
   * so the access ends straight away.
   */
  async removeOrganizationAccess(userId: string, organizationId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    if (organizationId === user.organizationId) {
      throw new BadRequestException(
        `${organization.name} is ${user.firstName}'s primary organization. Deactivate the account instead, or move it first.`,
      );
    }
    const result = await this.prisma.userOrganization.deleteMany({ where: { userId, organizationId } });
    if (result.count === 0) {
      throw new NotFoundException(`${user.firstName} isn't a member of ${organization.name}`);
    }
    return { organizationId, organizationName: organization.name };
  }

  /**
   * Grants a user access to another organization by creating/updating their UserOrganization
   * membership row. This is the only way to add a user to an org they're not already in —
   * there is no self-service "join org" flow, by design (orgs are tenant boundaries).
   */
  async grantOrganizationAccess(userId: string, organizationId: string, roles?: UserRole[]) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Their primary org isn't a membership to grant — its roles live on the User row
    if (organizationId === user.organizationId) {
      return this.updateMembershipRoles(userId, organizationId, roles && roles.length > 0 ? roles : user.roles);
    }

    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    const membership = await this.prisma.userOrganization.upsert({
      where: { userId_organizationId: { userId, organizationId } },
      create: {
        userId,
        organizationId,
        roles: roles && roles.length > 0 ? roles : user.roles,
        isDefault: false,
      },
      update:
        roles && roles.length > 0
          ? { roles, ...(!canHoldPin(roles) && { pinHash: null, pinSetAt: null }) }
          : {},
    });

    return {
      organizationId: membership.organizationId,
      organizationName: organization.name,
      roles: membership.roles,
      isDefault: membership.isDefault,
    };
  }
}
