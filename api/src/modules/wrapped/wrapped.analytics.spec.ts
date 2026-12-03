import { summariseFunnel, UsageRow } from './wrapped.analytics';

const row = (o: Partial<UsageRow> = {}): UsageRow => ({
  revokedAt: null, sendStatus: null, firstOpenedAt: null, furthestCard: 0, finishedAt: null,
  sharedAt: null, replayCount: 0, brandClickedAt: null, brandClickCount: 0, ...o,
});
const opened = new Date();

describe('summariseFunnel', () => {
  it('is all zeros with no diners', () => {
    expect(summariseFunnel([])).toEqual({
      links: 0, sent: 0, opened: 0, openedOfSent: 0, finished: 0, shared: 0, replayed: 0, brandClicked: 0, brandClicks: 0, cardShares: [], leftAt: [],
    });
  });

  it('counts the funnel', () => {
    const f = summariseFunnel([
      row({ sendStatus: 'SENT', firstOpenedAt: opened, furthestCard: 8, finishedAt: opened, sharedAt: opened, brandClickedAt: opened, brandClickCount: 2, replayCount: 1 }),
      row({ sendStatus: 'SENT', firstOpenedAt: opened, furthestCard: 2 }),
      row({ sendStatus: 'SENT' }), // sent, never opened
      row({ firstOpenedAt: opened, furthestCard: 4, finishedAt: opened }), // opened a link the owner shared by hand
      row({ sendStatus: 'FAILED' }),
    ]);
    expect(f).toMatchObject({ links: 5, sent: 3, opened: 3, openedOfSent: 2, finished: 2, shared: 1, replayed: 1, brandClicked: 1, brandClicks: 2 });
  });

  it('says which card people leave on, counting only those who opened and did not finish', () => {
    const f = summariseFunnel([
      row({ firstOpenedAt: opened, furthestCard: 2 }), // on card 3
      row({ firstOpenedAt: opened, furthestCard: 2 }),
      row({ firstOpenedAt: opened, furthestCard: 5 }), // on card 6
      row({ firstOpenedAt: opened, furthestCard: 8, finishedAt: opened }), // finished: not a drop-off
      row({ furthestCard: 0 }), // never opened: not a drop-off
    ]);
    expect(f.leftAt).toEqual([{ card: 3, diners: 2 }, { card: 6, diners: 1 }]);
  });

  it('tallies pictures shared by card, most shared first, ignoring unknown keys and turned-off links', () => {
    const f = summariseFunnel([
      row({ cardShares: { meal: 2, top: 1 } }),
      row({ cardShares: { meal: 1, bogus: 9, streak: 'x' } }),
      row({ cardShares: null }),
      row({ revokedAt: new Date(), cardShares: { top: 50 } }),
    ]);
    expect(f.cardShares).toEqual([{ card: 'meal', shares: 3 }, { card: 'top', shares: 1 }]);
  });

  it('ignores turned-off links everywhere', () => {
    const f = summariseFunnel([row({ revokedAt: new Date(), sendStatus: 'SENT', firstOpenedAt: opened, finishedAt: opened, sharedAt: opened })]);
    expect(f.links).toBe(0);
    expect(f.opened).toBe(0);
    expect(f.shared).toBe(0);
  });

  it('holds only counts, never a person or an amount', () => {
    const keys = Object.keys(summariseFunnel([row()])).join(' ').toLowerCase();
    expect(keys).not.toMatch(/name|phone|amount|price|spend|total|revenue/);
  });
});
