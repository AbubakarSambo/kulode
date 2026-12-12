import { businessMonths, businessWeekStart, parsePeriod, periodWindows } from './period.rules';

const at = (iso: string) => new Date(iso);
const iso = (window: { start: Date; end: Date } | null) =>
  window && [window.start.toISOString(), window.end.toISOString()];

describe('periodWindows', () => {
  const now = at('2026-12-12T13:00:00.000Z');

  it('starts the month at 5am Lagos on the 1st and runs to now', () => {
    expect(iso(periodWindows('current_month', now).current)).toEqual([
      '2026-12-01T04:00:00.000Z',
      '2026-12-12T13:00:00.000Z',
    ]);
  });

  it('compares the month so far with the same days of last month', () => {
    expect(iso(periodWindows('current_month', now).prior)).toEqual([
      '2026-11-01T04:00:00.000Z',
      '2026-11-12T13:00:00.000Z',
    ]);
  });

  it('stays in the old month until 5am Lagos on the 1st', () => {
    expect(periodWindows('current_month', at('2027-01-01T03:59:00.000Z')).current.start.toISOString()).toBe(
      '2026-12-01T04:00:00.000Z',
    );
  });

  it('does not let a shorter previous month run into this one', () => {
    expect(iso(periodWindows('current_month', at('2027-03-31T12:00:00.000Z')).prior)).toEqual([
      '2027-02-01T04:00:00.000Z',
      '2027-03-01T03:59:59.999Z',
    ]);
  });

  it('counts today as one of the last 30 business days', () => {
    const { current, prior } = periodWindows('last_30_days', now);
    expect(current.start.toISOString()).toBe('2026-11-13T04:00:00.000Z');
    expect(iso(prior)).toEqual(['2026-10-14T04:00:00.000Z', '2026-11-12T13:00:00.000Z']);
  });

  it('has nothing to compare with when the earlier period predates operations', () => {
    expect(periodWindows('last_90_days', now).prior).toBeNull();
    expect(periodWindows('ytd', now).prior).toBeNull();
    expect(periodWindows('ytd', now).current.start.toISOString()).toBe('2026-09-01T04:00:00.000Z');
  });
});

describe('businessWeekStart', () => {
  it('is 5am Lagos on Sunday', () => {
    expect(businessWeekStart(at('2026-12-12T13:00:00.000Z')).toISOString()).toBe('2026-12-06T04:00:00.000Z');
  });
});

describe('businessMonths', () => {
  it('lists whole business months since operations began', () => {
    const months = businessMonths(at('2026-12-12T13:00:00.000Z'), 6);
    expect(months.map((m) => m.label)).toEqual(['Sep', 'Oct', 'Nov', 'Dec']);
    expect(iso(months[2])).toEqual(['2026-11-01T04:00:00.000Z', '2026-12-01T03:59:59.999Z']);
  });
});

describe('parsePeriod', () => {
  it('falls back to the current month for anything unknown', () => {
    expect(parsePeriod('last_90_days')).toBe('last_90_days');
    expect(parsePeriod('nonsense')).toBe('current_month');
    expect(parsePeriod(undefined)).toBe('current_month');
  });
});
