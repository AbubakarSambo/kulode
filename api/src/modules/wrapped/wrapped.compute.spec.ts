import {
  buildWrapped,
  ItemRow,
  longestWeekStreak,
  MIN_VISITS,
  OrderRow,
  firstNameOf,
  slotForHour,
  topPercent,
  weekdayOf,
} from './wrapped.compute';

const order = (customerId: string, day: string, hour = 19): OrderRow => ({ customerId, day, hour });
const item = (customerId: string, name: string, quantity: number, kind?: 'food' | 'drink'): ItemRow => ({
  customerId,
  name,
  quantity,
  isFood: kind === 'food',
  isDrink: kind === 'drink',
});

describe('wrapped compute', () => {
  it('maps hours to time slots', () => {
    expect(slotForHour(8)).toBe('breakfast');
    expect(slotForHour(13)).toBe('lunch');
    expect(slotForHour(16)).toBe('afternoon');
    expect(slotForHour(20)).toBe('dinner');
    expect(slotForHour(23)).toBe('late-night');
    expect(slotForHour(2)).toBe('late-night');
  });

  it('finds the longest run of consecutive weeks', () => {
    // Mon 2026-03-02, Mon 03-09, Tue 03-17 (consecutive weeks), then a gap, then 04-20
    expect(longestWeekStreak(['2026-03-02', '2026-03-09', '2026-03-17', '2026-04-20'])).toBe(3);
    expect(longestWeekStreak(['2026-03-02', '2026-03-04'])).toBe(1);
    expect(longestWeekStreak([])).toBe(0);
  });

  it('weeks run Monday to Sunday', () => {
    // Sunday 8 March and Monday 9 March are different weeks
    expect(longestWeekStreak(['2026-03-08', '2026-03-09'])).toBe(2);
    expect(longestWeekStreak(['2026-03-02', '2026-03-08'])).toBe(1);
  });

  it('reads the weekday from a trading day', () => {
    expect(weekdayOf('2026-12-04')).toBe(5); // Friday
  });

  it('skips titles when picking the first name', () => {
    expect(firstNameOf('Ada Obi')).toBe('Ada');
    expect(firstNameOf('Mr Tunde Bello')).toBe('Tunde');
    expect(firstNameOf('Mr. Tunde Bello')).toBe('Tunde');
    expect(firstNameOf('MRS Ngozi Eze')).toBe('Ngozi');
    expect(firstNameOf('Dr Chief Alhaji Musa Bello')).toBe('Musa');
    expect(firstNameOf('  Chinedu   Okafor ')).toBe('Chinedu');
    expect(firstNameOf('Mark Smith')).toBe('Mark'); // starts with "Mar" not a title
  });

  it('gives no first name when only a title or a surname is left', () => {
    expect(firstNameOf('Mr')).toBe('');
    expect(firstNameOf('Mr.')).toBe('');
    expect(firstNameOf('Mr Bello')).toBe('');
    expect(firstNameOf('')).toBe('');
    expect(firstNameOf('12345')).toBe('');
  });

  it('leaves out diners with too few separate days', () => {
    const orders = [order('a', '2026-01-02'), order('a', '2026-01-02'), order('a', '2026-01-09')];
    const result = buildWrapped(2026, orders, [], new Map([['a', 'Ada Obi']]));
    expect(MIN_VISITS).toBe(3);
    expect(result.size).toBe(0); // two orders on one night is one visit; two visits is not enough
  });

  it('builds one diner\'s review', () => {
    const orders = [
      order('a', '2026-01-02', 20), // Friday
      order('a', '2026-01-09', 20), // Friday
      order('a', '2026-01-16', 21), // Friday
      order('a', '2026-01-21', 13), // Wednesday
    ];
    const items = [
      item('a', 'Jollof Rice', 6, 'food'),
      item('a', 'Suya', 3, 'food'),
      item('a', 'Chapman', 5, 'drink'),
      item('a', 'Small Chops', 1),
    ];
    const data = buildWrapped(2026, orders, items, new Map([['a', 'Ada Obi']])).get('a')!;
    expect(data.firstName).toBe('Ada');
    expect(data.visits).toBe(4);
    expect(data.firstVisit).toBe('2026-01-02');
    expect(data.topWeekday).toEqual({ name: 'Friday', visits: 3 });
    expect(data.timeSlot).toBe('dinner');
    expect(data.peakHour).toBe(20);
    expect(data.topMeal).toEqual({ name: 'Jollof Rice', quantity: 6 });
    expect(data.topDrink).toEqual({ name: 'Chapman', quantity: 5 });
    expect(data.topItems.map((i) => i.name)).toEqual(['Jollof Rice', 'Chapman', 'Suya']);
    expect(data.longestStreakWeeks).toBe(4); // weeks of 29 Dec, 5, 12 and 19 Jan
    expect(data.standing).toBeNull(); // too few customers to rank
  });

  it('has no drink card when they never ordered a drink', () => {
    const orders = ['2026-02-02', '2026-02-09', '2026-02-16'].map((d) => order('a', d));
    const data = buildWrapped(2026, orders, [item('a', 'Jollof Rice', 3, 'food')], new Map([['a', 'Ada']])).get('a')!;
    expect(data.topDrink).toBeNull();
  });

  it('only shows standing to the top quarter of enough regulars', () => {
    const names = new Map<string, string>();
    const orders: OrderRow[] = [];
    // 24 customers; customer "c0" visits most (8 days), others fewer
    for (let c = 0; c < 24; c++) {
      names.set(`c${c}`, `Customer ${c}`);
      const days = c === 0 ? 8 : c < 6 ? 6 : 3;
      for (let d = 0; d < days; d++) orders.push(order(`c${c}`, `2026-03-${String(d + 1).padStart(2, '0')}`));
    }
    const result = buildWrapped(2026, orders, [], names);
    expect(result.get('c0')!.standing).toEqual({ topPercent: 5 }); // 1 of 24
    expect(result.get('c10')!.standing).toBeNull(); // bottom group is never told its rank
  });

  it('computes top percent from how many came more often', () => {
    expect(topPercent(10, [10, 8, 5, 3])).toBe(25);
    expect(topPercent(3, [10, 8, 5, 3])).toBe(100);
  });

  // The rule that matters most. Whatever goes in, no money-shaped key may ever come out.
  it('never produces a money field', () => {
    const orders = ['2026-04-03', '2026-04-10', '2026-04-17'].map((d) => order('a', d));
    const items = [item('a', 'Jollof Rice', 3, 'food'), item('a', 'Chapman', 3, 'drink')];
    const data = buildWrapped(2026, orders, items, new Map([['a', 'Ada Obi']])).get('a')!;
    const keys: string[] = [];
    const walk = (value: unknown) => {
      if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          keys.push(k.toLowerCase());
          walk(v);
        }
      }
    };
    walk(data);
    for (const key of keys) {
      expect(key).not.toMatch(/amount|price|spend|spent|total|revenue|naira|cost|paid|balance|credit|discount/);
    }
  });
});
