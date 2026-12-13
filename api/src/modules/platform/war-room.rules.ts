// The judgement calls behind the platform war room, kept free of the database so they can be tested.

const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
/** A business day runs 5am to 5am Lagos, so it starts at 04:00 UTC. */
const BUSINESS_DAY_OFFSET_MS = 4 * HOUR_MS;

export function businessDayStart(now: Date): Date {
  return new Date(Math.floor((now.getTime() - BUSINESS_DAY_OFFSET_MS) / DAY_MS) * DAY_MS + BUSINESS_DAY_OFFSET_MS);
}

/** 'YYYY-MM-DD' of the business day `daysAgo` before the one `now` falls in. */
export function businessDayKey(now: Date, daysAgo: number): string {
  return new Date(businessDayStart(now).getTime() - daysAgo * DAY_MS).toISOString().slice(0, 10);
}

export interface DayStats {
  orders: number;
  sales: number;
  /** The part of the day's orders and sales placed by the time of day it is now. */
  ordersByNow: number;
  salesByNow: number;
}

export const EMPTY_DAY: DayStats = { orders: 0, sales: 0, ordersByNow: 0, salesByNow: 0 };

/** Days back for the "this week" window: the 7 full business days before today. */
const WEEK = [1, 2, 3, 4, 5, 6, 7];

/**
 * Orders in the last 7 full days against the venue's own weekly average over the 4 weeks before.
 * Null until there is at least one full earlier week to compare with.
 */
export function changeFromUsual(days: DayStats[], daysSinceFirstOrder: number): number | null {
  const earlierWeeks = Math.min(4, Math.floor((daysSinceFirstOrder - 7) / 7));
  if (earlierWeeks < 1) return null;
  const sum = (indexes: number[]) => indexes.reduce((total, i) => total + (days[i]?.orders ?? 0), 0);
  const usual = sum(Array.from({ length: earlierWeeks * 7 }, (_, i) => i + 8)) / earlierWeeks;
  if (usual === 0) return null;
  return Math.round(((sum(WEEK) - usual) / usual) * 100);
}

/** True when the venue had orders by this time on at least 3 of the last 4 same weekdays, and none today. */
export function isQuietForThisHour(days: DayStats[]): boolean {
  if ((days[0]?.orders ?? 0) > 0) return false;
  return [7, 14, 21, 28].filter((i) => (days[i]?.ordersByNow ?? 0) > 0).length >= 3;
}

export type Severity = 'critical' | 'warning' | 'info';

export interface Issue {
  kind:
    | 'QUIET_NOW'
    | 'PRINT_AGENT_OFFLINE'
    | 'PRINTS_FAILING'
    | 'PAYING_QUIET'
    | 'PAST_DUE'
    | 'RENEWAL_DUE'
    | 'TRIAL_ENDING'
    | 'NO_PAYMENT_RECORD'
    | 'STALLED_SIGNUP';
  severity: Severity;
  reason: string;
}

export interface VenueSignals {
  now: Date;
  createdAt: Date;
  isPaying: boolean;
  isPastDue: boolean;
  isTrialing: boolean;
  trialEndDate: Date | null;
  subscriptionEndDate: Date | null;
  hasPaymentRecord: boolean;
  usesPos: boolean;
  hasEverOrdered: boolean;
  hasEverInvoiced: boolean;
  orderedInLastHour: boolean;
  /** Marked active on a paid plan, but with no date it runs until. */
  isPaidPlanWithoutEndDate: boolean;
  /** Orders or invoices in the last 7 days. */
  activityLast7Days: number;
  quietForThisHour: boolean;
  printAgentPaired: boolean;
  printAgentLastSeenAt: Date | null;
  failedPrintsToday: number;
}

/** An agent polls every few seconds, so this long without a word means it is off or cut off. */
export const AGENT_OFFLINE_AFTER_MS = 10 * 60 * 1000;
const FAILED_PRINTS_WORTH_A_LOOK = 5;

export function findIssues(v: VenueSignals): Issue[] {
  const issues: Issue[] = [];
  const add = (kind: Issue['kind'], severity: Severity, reason: string) => issues.push({ kind, severity, reason });
  const daysUntil = (date: Date) => Math.ceil((date.getTime() - v.now.getTime()) / DAY_MS);
  const inDays = (n: number) => (n <= 1 ? 'within a day' : `in ${n} days`);

  if (v.quietForThisHour) {
    add('QUIET_NOW', 'critical', 'Usually trading by now, no orders today');
  }
  // Only while the venue is trading: plenty switch the PC off overnight.
  const agentSilent =
    !v.printAgentLastSeenAt || v.now.getTime() - v.printAgentLastSeenAt.getTime() > AGENT_OFFLINE_AFTER_MS;
  if (v.printAgentPaired && v.orderedInLastHour && agentSilent) {
    add('PRINT_AGENT_OFFLINE', 'critical', 'Taking orders but the print agent is offline');
  }
  if (v.failedPrintsToday >= FAILED_PRINTS_WORTH_A_LOOK) {
    add('PRINTS_FAILING', 'warning', `${v.failedPrintsToday} prints failed today`);
  }
  if (v.isPaying && v.activityLast7Days === 0) {
    add('PAYING_QUIET', 'critical', 'Paying, but nothing recorded in 7 days');
  }
  if (v.isPastDue) {
    add('PAST_DUE', 'critical', 'Payment is past due');
  }
  if (v.isPaying && v.subscriptionEndDate && daysUntil(v.subscriptionEndDate) <= 7) {
    add('RENEWAL_DUE', 'warning', `Plan ends ${inDays(daysUntil(v.subscriptionEndDate))}`);
  }
  if (v.isTrialing && v.trialEndDate && v.activityLast7Days > 0) {
    const left = daysUntil(v.trialEndDate);
    if (left >= 0 && left <= 7) add('TRIAL_ENDING', 'warning', `Using it, trial ends ${inDays(left)}`);
  }
  if (v.isPaying && !v.hasPaymentRecord) {
    add('NO_PAYMENT_RECORD', 'warning', 'On a paid plan with no payment on record');
  }
  if (v.isPaidPlanWithoutEndDate) {
    add('NO_PAYMENT_RECORD', 'warning', 'Marked active on a paid plan with no end date');
  }
  const ageDays = Math.floor((v.now.getTime() - v.createdAt.getTime()) / DAY_MS);
  if (v.usesPos && !v.hasEverOrdered && !v.hasEverInvoiced && ageDays >= 3 && ageDays <= 30) {
    add('STALLED_SIGNUP', 'info', `Signed up ${ageDays} days ago, no first order yet`);
  }
  return issues;
}

export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
