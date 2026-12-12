import { Prisma, PlanTier, SubscriptionStatus } from '@prisma/client';

/**
 * Operations started on 1 September 2026. No platform-admin figure counts anything before the start
 * of that business day (5am Lagos, which is 04:00 UTC — Lagos has no daylight saving).
 */
export const PLATFORM_DATA_START = new Date('2026-09-01T04:00:00.000Z');

export const PAID_PLAN_TIERS: PlanTier[] = [PlanTier.STARTER, PlanTier.PRO, PlanTier.BUSINESS];

export function demoOrgIds(): string[] {
  return (process.env.DEMO_ORG_IDS ?? '').split(',').map((v) => v.trim()).filter(Boolean);
}

/**
 * The organizations platform figures are about: not test or demo accounts, and either signed up
 * since operations started, or older but seen doing something since (or still on a paid plan).
 */
export function liveOrgWhere(now: Date = new Date()): Prisma.OrganizationWhereInput {
  const since = { gte: PLATFORM_DATA_START };
  return {
    isTestAccount: false,
    id: { notIn: demoOrgIds() },
    // Wrapped in AND so a caller can spread this and still add its own OR.
    AND: [
      {
        OR: [
          { createdAt: since },
          { orders: { some: { createdAt: since } } },
          { invoices: { some: { createdAt: since } } },
          { subscriptionPayments: { some: { createdAt: since } } },
          {
            isGrandfathered: false,
            subscriptionStatus: SubscriptionStatus.ACTIVE,
            planTier: { in: PAID_PLAN_TIERS },
            subscriptionEndDate: { gt: now },
          },
        ],
      },
    ],
  };
}
