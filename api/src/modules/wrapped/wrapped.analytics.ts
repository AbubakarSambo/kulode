// How diners use their year in review. Counts and times only: no name, phone, location or amount is
// ever recorded. Pure functions here; the database work is in WrappedAnalyticsService.

export const WRAPPED_EVENT_TYPES = ['card', 'finish', 'share', 'card_share', 'replay', 'brand'] as const;
export type WrappedEventType = (typeof WRAPPED_EVENT_TYPES)[number];

/** The cards a diner can share as a picture. Anything else is rejected rather than stored. */
export const SHAREABLE_CARDS = ['visits', 'weekday', 'time', 'meal', 'drink', 'top', 'streak', 'standing'] as const;
export type ShareableCard = (typeof SHAREABLE_CARDS)[number];

/** The page never has more cards than this; anything above is rejected rather than stored. */
export const MAX_CARD_INDEX = 30;

export interface UsageRow {
  revokedAt: Date | null;
  sendStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED' | null;
  firstOpenedAt: Date | null;
  furthestCard: number;
  finishedAt: Date | null;
  sharedAt: Date | null;
  replayCount: number;
  brandClickedAt: Date | null;
  brandClickCount: number;
  cardShares?: unknown;
}

export interface Funnel {
  /** Diners with a link that is switched on. */
  links: number;
  /** Links sent on WhatsApp. */
  sent: number;
  /** Reached the second card (so a link preview fetched automatically does not count). */
  opened: number;
  /** Of the links sent on WhatsApp, how many were opened. */
  openedOfSent: number;
  finished: number;
  shared: number;
  replayed: number;
  /** Diners who tapped "Powered by TariOne", and taps in total. */
  brandClicked: number;
  brandClicks: number;
  /** Diners who opened it but left before the end, by the card they were on (1 = first card). */
  leftAt: { card: number; diners: number }[];
  /** Pictures shared, by card, most shared first. */
  cardShares: { card: string; shares: number }[];
}

function sumCardShares(rows: UsageRow[]): Funnel['cardShares'] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    if (!r.cardShares || typeof r.cardShares !== 'object' || Array.isArray(r.cardShares)) continue;
    for (const [card, n] of Object.entries(r.cardShares as Record<string, unknown>)) {
      if ((SHAREABLE_CARDS as readonly string[]).includes(card) && typeof n === 'number' && n > 0) totals.set(card, (totals.get(card) ?? 0) + n);
    }
  }
  return [...totals.entries()].map(([card, shares]) => ({ card, shares })).sort((a, b) => b.shares - a.shares || a.card.localeCompare(b.card));
}

export function summariseFunnel(rows: UsageRow[]): Funnel {
  const live = rows.filter((r) => !r.revokedAt);
  const left = new Map<number, number>();
  for (const r of live) {
    if (r.firstOpenedAt && !r.finishedAt) left.set(r.furthestCard + 1, (left.get(r.furthestCard + 1) ?? 0) + 1);
  }
  return {
    links: live.length,
    sent: live.filter((r) => r.sendStatus === 'SENT').length,
    opened: live.filter((r) => r.firstOpenedAt).length,
    openedOfSent: live.filter((r) => r.sendStatus === 'SENT' && r.firstOpenedAt).length,
    finished: live.filter((r) => r.finishedAt).length,
    shared: live.filter((r) => r.sharedAt).length,
    replayed: live.filter((r) => r.replayCount > 0).length,
    brandClicked: live.filter((r) => r.brandClickedAt).length,
    brandClicks: live.reduce((n, r) => n + r.brandClickCount, 0),
    cardShares: sumCardShares(live),
    leftAt: [...left.entries()].sort((a, b) => a[0] - b[0]).map(([card, diners]) => ({ card, diners })),
  };
}
