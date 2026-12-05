import { buildOwnerReview, OwnerReviewInput } from './year-review.compute';

const base = (o: Partial<OwnerReviewInput> = {}): OwnerReviewInput => ({
  year: 2026,
  days: [
    { day: '2026-03-06', orders: 40, sales: 400_000 }, // Friday, March
    { day: '2026-03-13', orders: 30, sales: 250_000 },
    { day: '2026-07-01', orders: 20, sales: 100_000 }, // Wednesday
    { day: '2026-12-25', orders: 10, sales: 900_000 }, // the biggest takings day
  ],
  previousDays: [],
  hours: [{ hour: 13, orders: 20 }, { hour: 20, orders: 60 }, { hour: 21, orders: 30 }],
  items: [
    { name: 'Jollof Rice', quantity: 120, isFood: true, isDrink: false },
    { name: 'Suya', quantity: 80, isFood: true, isDrink: false },
    { name: 'Chapman', quantity: 95, isFood: false, isDrink: true },
    { name: 'Small Chops', quantity: 10, isFood: false, isDrink: false },
  ],
  previousItems: [],
  customers: [
    { name: 'Ada Obi', visits: 12, firstEverDay: '2025-02-01' },
    { name: 'Tunde Bello', visits: 8, firstEverDay: '2026-02-10' },
    { name: 'Ngozi Eze', visits: 3, firstEverDay: '2026-05-10' },
    { name: 'One Time', visits: 1, firstEverDay: '2026-06-01' },
  ],
  staff: [{ name: 'Chidi Okoro', orders: 60 }, { name: 'Amaka Nwosu', orders: 30 }, { name: 'Ibrahim Musa', orders: 10 }, { name: 'Zero Orders', orders: 0 }],
  firstOrderDay: '2025-01-10',
  ...o,
});

describe('buildOwnerReview', () => {
  it('has no review when there are too few orders to tell a story', () => {
    expect(buildOwnerReview(base({ days: [{ day: '2026-03-06', orders: 29, sales: 1 }] }))).toBeNull();
  });

  it('totals the year', () => {
    const r = buildOwnerReview(base())!;
    expect(r.totals).toEqual({ orders: 100, sales: 1_650_000, averageOrder: 16_500 });
    expect(r.previous).toBeNull();
    expect(r.startedOn).toBeNull();
  });

  it('finds the best month, busiest weekday, peak hour and biggest day', () => {
    const r = buildOwnerReview(base())!;
    expect(r.bestMonth).toEqual({ month: 12, name: 'December', orders: 10, sales: 900_000 });
    expect(r.topWeekday).toEqual({ name: 'Friday', orders: 80 }); // 2026-03-06 and 03-13 are Fridays
    expect(r.peakHour).toBe(20);
    expect(r.biggestDay).toEqual({ day: '2026-12-25', orders: 10, sales: 900_000 });
  });

  it('picks the top meal and drink and the top five items', () => {
    const r = buildOwnerReview(base())!;
    expect(r.topMeal).toEqual({ name: 'Jollof Rice', quantity: 120 });
    expect(r.topDrink).toEqual({ name: 'Chapman', quantity: 95 });
    expect(r.topItems.map((i) => i.name)).toEqual(['Jollof Rice', 'Chapman', 'Suya', 'Small Chops']);
  });

  it('compares with last year when there was one', () => {
    const r = buildOwnerReview(base({ previousDays: [{ day: '2025-05-01', orders: 50, sales: 500_000 }] }))!;
    expect(r.previous).toEqual({ orders: 50, sales: 500_000 });
  });

  it('names the dish that grew most, only against a real base and a real last year', () => {
    const r = buildOwnerReview(
      base({
        previousItems: [
          { name: 'Jollof Rice', quantity: 100, isFood: true, isDrink: false }, // +20
          { name: 'Suya', quantity: 20, isFood: true, isDrink: false }, // +60
          { name: 'Chapman', quantity: 2, isFood: false, isDrink: true }, // base too small
        ],
      }),
    )!;
    expect(r.riser).toEqual({ name: 'Suya', from: 20, to: 80 });
    expect(buildOwnerReview(base())!.riser).toBeNull();
  });

  it('counts customers, regulars and who is new this year', () => {
    const r = buildOwnerReview(base())!;
    expect(r.customers.identified).toBe(4);
    expect(r.customers.regulars).toBe(3);
    expect(r.customers.newThisYear).toBe(3); // everyone but Ada
    expect(r.customers.topRegulars).toEqual([
      { name: 'Ada Obi', visits: 12 },
      { name: 'Tunde Bello', visits: 8 },
      { name: 'Ngozi Eze', visits: 3 },
    ]);
  });

  it('lists the top three staff by orders, by first name, leaving out zero', () => {
    const r = buildOwnerReview(base())!;
    expect(r.team).toEqual([{ name: 'Chidi', orders: 60 }, { name: 'Amaka', orders: 30 }, { name: 'Ibrahim', orders: 10 }]);
  });

  it('says so when the restaurant started part-way through the year', () => {
    expect(buildOwnerReview(base({ firstOrderDay: '2026-03-02' }))!.startedOn).toBe('2026-03-02');
    expect(buildOwnerReview(base({ firstOrderDay: '2026-01-05' }))!.startedOn).toBeNull();
  });

  it('copes with no meals, no drinks and no staff recorded', () => {
    const r = buildOwnerReview(base({ items: [{ name: 'Small Chops', quantity: 10, isFood: false, isDrink: false }], staff: [], customers: [] }))!;
    expect(r.topMeal).toBeNull();
    expect(r.topDrink).toBeNull();
    expect(r.team).toEqual([]);
    expect(r.customers).toEqual({ identified: 0, newThisYear: 0, regulars: 0, topRegulars: [] });
  });
});
