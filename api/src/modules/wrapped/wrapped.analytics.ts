// How diners use their year in review. Counts and times only: no name, phone, location or amount is
// ever recorded. Pure functions here; the database work is in WrappedAnalyticsService.

export const WRAPPED_EVENT_TYPES = ['card', 'finish', 'share', 'replay', 'brand'] as const;
export type WrappedEventType = (typeof WRAPPED_EVENT_TYPES)[number];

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
    leftAt: [...left.entries()].sort((a, b) => a[0] - b[0]).map(([card, diners]) => ({ card, diners })),
  };
}
