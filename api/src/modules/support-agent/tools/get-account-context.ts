import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PLAN_LIMITS, effectivePlanFor, maxUsersFor } from '../../../common/plan-limits';
import type { ToolContext } from './diagnose-item-printing';

const PLANS_ARTICLE = 'articles/access-plans-and-roles.md';
const BILLING_ARTICLE = 'articles/billing.md';
const DAY_MS = 24 * 60 * 60 * 1000;

export type AccountFindingCode = 'TRIAL_ENDED' | 'SUBSCRIPTION_EXPIRED' | 'CANCELLED_AND_ENDED' | 'PAYMENT_PAST_DUE' | 'ON_TRIAL';

export type AccountFinding = {
  code: AccountFindingCode;
  severity: 'problem' | 'note' | 'info';
  evidence: Record<string, unknown>;
  fix: string;
  kb: string;
};

export type AccountContextResult = {
  plan: {
    stored: string;
    effective: string;
    status: string;
    billingPeriod: string | null;
    trialEndsOn: string | null;
    subscriptionEndsOn: string | null;
    grandfathered: boolean;
    readOnly: boolean;
  };
  // Pages the effective plan cannot open (for example "inventory" on a plan below Pro). Empty for
  // Pro and above and for grandfathered businesses, which skip plan checks.
  restrictedPages: string[];
  maxUsers: number | null;
  mode: string;
  // The two things a restaurant must do before guests can order online. Null for a retail shop, which
  // cannot use it. Same Paystack check as OnlineOrderingService.updateSettings.
  onlineOrdering: { enabled: boolean; paystackSetUp: boolean } | null;
  enabledModules: string;
  findings: AccountFinding[];
};

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

// Read-only. Reports the plan and settings that decide what a business can do, and nothing else:
// no names, contacts, bank or payment details. The organization comes from the signed-in session,
// never from the model, and the tool takes no input at all.
@Injectable()
export class GetAccountContextTool {
  constructor(private prisma: PrismaService) {}

  async run(ctx: ToolContext, now: Date = new Date()): Promise<AccountContextResult> {
    const org = await this.prisma.organization.findUnique({
      where: { id: ctx.organizationId },
      select: {
        planTier: true,
        subscriptionStatus: true,
        billingPeriod: true,
        trialEndDate: true,
        subscriptionEndDate: true,
        isGrandfathered: true,
        posMode: true,
        enabledModules: true,
        paystackSubaccountCode: true,
        onlineOrderingSettings: { select: { enabled: true } },
      },
    });
    if (!org) throw new Error('Organization not found');

    const effective = effectivePlanFor(org, now);
    const trialOver = org.subscriptionStatus === 'TRIALING' && !!org.trialEndDate && now > org.trialEndDate;
    // Same rule as the read-only guard: grandfathered businesses are never read-only.
    const readOnly = !org.isGrandfathered && (org.subscriptionStatus === 'EXPIRED' || trialOver);

    const findings: AccountFinding[] = [];
    if (trialOver) {
      findings.push({
        code: 'TRIAL_ENDED',
        severity: 'problem',
        evidence: { trialEndedOn: day(org.trialEndDate) },
        fix: 'The trial has ended, so the business is read-only and on the Free plan until an admin subscribes under Billing & Plans.',
        kb: PLANS_ARTICLE,
      });
    } else if (org.subscriptionStatus === 'EXPIRED') {
      findings.push({
        code: 'SUBSCRIPTION_EXPIRED',
        severity: 'problem',
        evidence: { plan: org.planTier },
        fix: 'The subscription has expired, so the business is read-only until an admin renews under Billing & Plans.',
        kb: BILLING_ARTICLE,
      });
    } else if (org.subscriptionStatus === 'CANCELLED' && effective === 'FREE') {
      findings.push({
        code: 'CANCELLED_AND_ENDED',
        severity: 'problem',
        evidence: { endedOn: day(org.subscriptionEndDate) },
        fix: 'The subscription was cancelled and has ended, so the business is on the Free plan.',
        kb: BILLING_ARTICLE,
      });
    } else if (org.subscriptionStatus === 'PAST_DUE') {
      findings.push({
        code: 'PAYMENT_PAST_DUE',
        severity: 'note',
        evidence: { plan: org.planTier },
        fix: 'The last renewal payment did not go through. It stays on its plan for now; an admin should check the payment method under Billing & Plans.',
        kb: BILLING_ARTICLE,
      });
    } else if (org.subscriptionStatus === 'TRIALING' && org.trialEndDate) {
      findings.push({
        code: 'ON_TRIAL',
        severity: 'info',
        evidence: { daysLeft: Math.max(0, Math.ceil((org.trialEndDate.getTime() - now.getTime()) / DAY_MS)), trialEndsOn: day(org.trialEndDate) },
        fix: 'The business is on a free trial with the features of its plan.',
        kb: PLANS_ARTICLE,
      });
    }

    const maxUsers = maxUsersFor(effective, org.subscriptionStatus);
    return {
      plan: {
        stored: org.planTier,
        effective,
        status: org.subscriptionStatus,
        billingPeriod: org.billingPeriod,
        trialEndsOn: day(org.trialEndDate),
        subscriptionEndsOn: day(org.subscriptionEndDate),
        grandfathered: org.isGrandfathered,
        readOnly,
      },
      restrictedPages: org.isGrandfathered ? [] : [...PLAN_LIMITS[effective].restrictedPages],
      maxUsers: Number.isFinite(maxUsers) ? maxUsers : null,
      mode: org.posMode,
      // Only whether Paystack is set up leaves this tool, never the code itself.
      onlineOrdering:
        org.posMode === 'RESTAURANT'
          ? { enabled: !!org.onlineOrderingSettings?.enabled, paystackSetUp: !!org.paystackSubaccountCode }
          : null,
      enabledModules: org.enabledModules,
      findings,
    };
  }
}

// What a trace keeps: the plan facts and finding codes, which hold no business data.
export function summarizeAccountContext(result: AccountContextResult) {
  return {
    summary: {
      plan: result.plan.effective,
      status: result.plan.status,
      readOnly: result.plan.readOnly,
      mode: result.mode,
      onlineOrdering: result.onlineOrdering,
      restrictedPages: result.restrictedPages.length,
      findings: result.findings.map((f) => f.code),
    },
    rowCount: result.findings.length,
  };
}
