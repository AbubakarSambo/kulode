import {
  businessDayKey,
  businessDayStart,
  changeFromUsual,
  DayStats,
  EMPTY_DAY,
  findIssues,
  isQuietForThisHour,
  VenueSignals,
} from './war-room.rules';

const day = (orders: number, ordersByNow = orders): DayStats => ({ orders, sales: 0, ordersByNow, salesByNow: 0 });
const history = (at: (daysAgo: number) => DayStats = () => EMPTY_DAY) => Array.from({ length: 36 }, (_, i) => at(i));

const now = new Date('2026-12-12T12:00:00Z');
const healthy: VenueSignals = {
  now,
  createdAt: new Date('2026-09-10T00:00:00Z'),
  isPaying: true,
  isPastDue: false,
  isTrialing: false,
  trialEndDate: null,
  subscriptionEndDate: new Date('2027-03-01T00:00:00Z'),
  hasPaymentRecord: true,
  usesPos: true,
  hasEverOrdered: true,
  hasEverInvoiced: false,
  orderedInLastHour: true,
  isPaidPlanWithoutEndDate: false,
  activityLast7Days: 100,
  quietForThisHour: false,
  printAgentPaired: true,
  printAgentLastSeenAt: new Date('2026-12-12T11:59:00Z'),
  failedPrintsToday: 0,
};
const kinds = (signals: Partial<VenueSignals>) => findIssues({ ...healthy, ...signals }).map((i) => i.kind);

describe('business day', () => {
  it('starts at 5am Lagos, so sales after midnight belong to the night before', () => {
    expect(businessDayStart(new Date('2026-12-12T03:59:00Z')).toISOString()).toBe('2026-12-11T04:00:00.000Z');
    expect(businessDayStart(new Date('2026-12-12T04:00:00Z')).toISOString()).toBe('2026-12-12T04:00:00.000Z');
    expect(businessDayKey(new Date('2026-12-12T02:00:00Z'), 0)).toBe('2026-12-11');
    expect(businessDayKey(new Date('2026-12-12T02:00:00Z'), 7)).toBe('2026-12-04');
  });
});

describe('changeFromUsual', () => {
  it('compares the last 7 full days with the weekly average before them, ignoring today', () => {
    const days = history((i) => (i === 0 ? day(999) : i <= 7 ? day(5) : day(10)));

    expect(changeFromUsual(days, 60)).toBe(-50);
  });

  it('only averages over weeks the venue was trading', () => {
    const days = history((i) => (i >= 1 && i <= 14 ? day(10) : EMPTY_DAY));

    expect(changeFromUsual(days, 14)).toBe(0);
  });

  it('says nothing until there is an earlier week to compare with', () => {
    expect(changeFromUsual(history(() => day(10)), 13)).toBeNull();
  });
});

describe('isQuietForThisHour', () => {
  const sameWeekdays = (i: number) => i > 0 && i % 7 === 0;

  it('flags a venue with nothing today that usually has orders by now', () => {
    expect(isQuietForThisHour(history((i) => (sameWeekdays(i) ? day(20, 5) : EMPTY_DAY)))).toBe(true);
  });

  it('leaves alone a venue that usually opens later in the day', () => {
    expect(isQuietForThisHour(history((i) => (sameWeekdays(i) ? day(20, 0) : EMPTY_DAY)))).toBe(false);
  });

  it('leaves alone a venue that has already ordered today', () => {
    expect(isQuietForThisHour(history((i) => (i % 7 === 0 ? day(20, 5) : EMPTY_DAY)))).toBe(false);
  });
});

describe('findIssues', () => {
  it('has nothing to say about a healthy venue', () => {
    expect(kinds({})).toEqual([]);
  });

  it('flags a silent print agent only while the venue is trading', () => {
    const printAgentLastSeenAt = new Date('2026-12-12T11:00:00Z');

    expect(kinds({ printAgentLastSeenAt })).toEqual(['PRINT_AGENT_OFFLINE']);
    expect(kinds({ printAgentLastSeenAt, orderedInLastHour: false })).toEqual([]);
  });

  it('flags failed prints from five in a day', () => {
    expect(kinds({ failedPrintsToday: 4 })).toEqual([]);
    expect(kinds({ failedPrintsToday: 5 })).toEqual(['PRINTS_FAILING']);
  });

  it('flags a paying venue gone quiet, and one with no payment behind it', () => {
    expect(kinds({ activityLast7Days: 0, orderedInLastHour: false, hasPaymentRecord: false })).toEqual([
      'PAYING_QUIET',
      'NO_PAYMENT_RECORD',
    ]);
  });

  it('flags a paid plan with no end date', () => {
    expect(kinds({ isPaying: false, isPaidPlanWithoutEndDate: true })).toEqual(['NO_PAYMENT_RECORD']);
  });

  it('flags a renewal and a used trial that are about to end', () => {
    expect(kinds({ subscriptionEndDate: new Date('2026-12-15T12:00:00Z') })).toEqual(['RENEWAL_DUE']);
    const trial = { isPaying: false, isTrialing: true, trialEndDate: new Date('2026-12-14T12:00:00Z') };
    expect(kinds(trial)).toEqual(['TRIAL_ENDING']);
    expect(kinds({ ...trial, activityLast7Days: 0, orderedInLastHour: false })).toEqual([]);
  });

  it('flags a recent sign-up that never started', () => {
    const fresh = { isPaying: false, hasEverOrdered: false, orderedInLastHour: false, activityLast7Days: 0 };

    expect(kinds({ ...fresh, createdAt: new Date('2026-12-05T00:00:00Z') })).toEqual(['STALLED_SIGNUP']);
    expect(kinds({ ...fresh, createdAt: new Date('2026-12-11T00:00:00Z') })).toEqual([]);
  });
});
