import { buildCustomerDebt, buildSalesReport, daypartsForShift, DEFAULT_DAYPARTS, ReportLine, ReportOrder } from './sales-report.builder';
import { comparisonRange, mostSpecificCategory } from './sales-report.service';

const line = (itemKey: string, category: string, department: ReportLine['department'], quantity: number, amount: number): ReportLine => ({
  itemKey,
  itemName: itemKey.toUpperCase(),
  category,
  department,
  quantity,
  amount,
});

const order = (hour: number, lines: ReportLine[], extra: Partial<ReportOrder> = {}): ReportOrder => ({
  placedMinute: hour * 60 + 30,
  orderType: 'Dine In',
  staffId: 'u1',
  discountAmount: 0,
  lines,
  payments: [{ method: 'CASH', amount: lines.reduce((s, l) => s + l.amount, 0) }],
  ...extra,
});

describe('buildSalesReport', () => {
  it('reports dollar items on their own and in no naira figure', () => {
    const pass = { ...line('pass', 'Lounge', 'OTHER', 2, 0), usdAmount: 40 };
    const input = { voids: [], catalog: [], staffNames: new Map() };
    const r = buildSalesReport({ ...input, orders: [order(8, [pass, line('rice', 'Mains', 'FOOD', 1, 3000)]), order(9, [pass])] });
    expect(r.usdItems).toEqual({ total: 80, quantity: 4, items: [{ name: 'PASS', quantity: 4, amount: 80 }] });
    expect(r.headline.grossSales).toBe(3000);
    expect(r.payments.total).toBe(3000);
    expect(buildSalesReport({ ...input, orders: [order(8, [line('rice', 'Mains', 'FOOD', 1, 3000)])] }).usdItems.items).toEqual([]);
  });

  const orders = [
    order(8, [line('rice', 'Mains', 'FOOD', 2, 6000), line('coke', 'Cold Drinks', 'DRINK', 1, 1000)]),
    order(13, [line('rice', 'Mains', 'FOOD', 1, 3000)], { discountAmount: 500, staffId: 'u2', orderType: 'Takeaway' }),
    order(23, [line('beer', 'Beer', 'DRINK', 3, 4500), line('wings', 'Sides', 'FOOD', 1, 2500)], {
      payments: [
        { method: 'TRANSFER', amount: 4000 },
        { method: 'CASH', amount: 3000 },
      ],
    }),
  ];
  const report = buildSalesReport({
    orders,
    voids: [{ staffId: 'u2', amount: 2000 }],
    catalog: [
      { itemKey: 'rice', department: 'FOOD' },
      { itemKey: 'wings', department: 'FOOD' },
      { itemKey: 'soup', department: 'FOOD' },
      { itemKey: 'coke', department: 'DRINK' },
      { itemKey: 'beer', department: 'DRINK' },
      { itemKey: 'wine', department: 'DRINK' },
      { itemKey: 'zobo', department: 'DRINK' },
    ],
    staffNames: new Map([
      ['u1', 'Ada Obi'],
      ['u2', 'Bayo Ade'],
    ]),
  });

  it('computes gross, discounts, net and the per-order headline numbers', () => {
    expect(report.headline).toEqual({
      grossSales: 17000,
      discounts: 500,
      netSales: 16500,
      returns: 0,
      netSalesAfterReturns: 16500,
      orders: 3,
      avgCheck: 5666.67,
      itemsSold: 8,
      itemsPerOrder: 2.67,
    });
  });

  it('rolls categories up into departments that sum to the grand total', () => {
    const food = report.departments.find((d) => d.key === 'FOOD')!;
    const drink = report.departments.find((d) => d.key === 'DRINK')!;
    expect(food).toMatchObject({ name: 'Kitchen', quantity: 4, revenue: 11500, avgPrice: 2875 });
    expect(drink).toMatchObject({ name: 'Bar', quantity: 4, revenue: 5500 });
    expect(food.revenue + drink.revenue).toBe(report.totals.revenue);
    expect(food.categories.map((c) => c.name)).toEqual(['Mains', 'Sides']);
    expect(report.departments[0].key).toBe('FOOD');
  });

  it('counts menu items that sold nothing, per department', () => {
    expect(report.departments.find((d) => d.key === 'FOOD')!.zeroSalesCount).toBe(1);
    expect(report.departments.find((d) => d.key === 'DRINK')!.zeroSalesCount).toBe(2);
  });

  it('never lists a top-5 item in the bottom 5', () => {
    const food = report.departments.find((d) => d.key === 'FOOD')!;
    expect(food.topItems.map((i) => i.name)).toEqual(['RICE', 'WINGS']);
    expect(food.bottomItems).toEqual([]);
  });

  it('buckets orders into dayparts, with Late crossing midnight', () => {
    const byName = Object.fromEntries(report.dayparts.map((d) => [d.name, d]));
    expect(byName.Breakfast).toMatchObject({ orders: 1, sales: 7000 });
    expect(byName.Lunch).toMatchObject({ orders: 1, sales: 3000 });
    expect(byName.Late).toMatchObject({ orders: 1, sales: 7000 });
  });

  it('splits order types, payments and staff', () => {
    expect(report.orderTypes).toEqual([
      { name: 'Dine In', orders: 2, sales: 14000, salesPercent: 82.35 },
      { name: 'Takeaway', orders: 1, sales: 3000, salesPercent: 17.65 },
    ]);
    expect(report.payments.methods.find((m) => m.method === 'CASH')!.amount).toBe(13000);
    const bayo = report.staff.find((s) => s.name === 'Bayo Ade')!;
    expect(bayo).toMatchObject({ orders: 1, sales: 3000, voids: 1, voidAmount: 2000, discounts: 500 });
  });

  it('reports voids beside gross sales without deducting them', () => {
    expect(report.controls.voids).toEqual({ amount: 2000, count: 1, percentOfSales: 11.76 });
    expect(report.controls.discounts).toEqual({ amount: 500, count: 1 });
  });

  it('shows the bottom 5 from items beyond the top 5', () => {
    const lines = Array.from({ length: 12 }, (_, i) => line(`i${i}`, 'C', 'FOOD', 1, (i + 1) * 100));
    const r = buildSalesReport({ orders: [order(12, lines)], voids: [], catalog: [], staffNames: new Map() });
    const dept = r.departments[0];
    expect(dept.topItems.map((i) => i.revenue)).toEqual([1200, 1100, 1000, 900, 800]);
    expect(dept.bottomItems.map((i) => i.revenue)).toEqual([100, 200, 300, 400, 500]);
  });
});

describe('comparisonRange', () => {
  it('compares a single day with the same weekday last week', () => {
    expect(comparisonRange('2026-11-04', '2026-11-04')).toEqual({ from: '2026-10-28', to: '2026-10-28', label: 'same weekday last week' });
  });

  it('compares month-to-date with the same dates last month', () => {
    expect(comparisonRange('2026-11-01', '2026-11-04', 'month')).toMatchObject({ from: '2026-10-01', to: '2026-10-04' });
    expect(comparisonRange('2026-03-01', '2026-03-31')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('compares a week with the week before, even one starting on the 1st', () => {
    expect(comparisonRange('2026-11-01', '2026-11-07', 'week')).toMatchObject({ from: '2026-10-25', to: '2026-10-31' });
    expect(comparisonRange('2026-11-01', '2026-11-07')).toMatchObject({ from: '2026-10-25', to: '2026-10-31' });
  });

  it('compares a long range with the equally long period before it', () => {
    expect(comparisonRange('2026-10-10', '2026-10-29')).toEqual({ from: '2026-09-20', to: '2026-10-09', label: 'previous 20 days' });
  });
});

describe('mostSpecificCategory', () => {
  it('picks the category with the fewest items over a broad one', () => {
    const kitchen = { name: 'Kitchen', department: 'FOOD' as const, size: 120, sortOrder: 0 };
    const eatUp = { name: 'Eat Up!', department: 'FOOD' as const, size: 14, sortOrder: 5 };
    expect(mostSpecificCategory([kitchen, eatUp])).toBe(eatUp);
    expect(mostSpecificCategory([eatUp, kitchen])).toBe(eatUp);
    expect(mostSpecificCategory([undefined])).toBeUndefined();
  });
});

describe('daypartsForShift', () => {
  it('keeps breakfast-to-late for all-day and daytime businesses', () => {
    expect(daypartsForShift({ shiftStartTime: '00:00', shiftEndTime: '23:59' })).toBe(DEFAULT_DAYPARTS);
    expect(daypartsForShift({ shiftStartTime: '07:00', shiftEndTime: '21:00' })).toBe(DEFAULT_DAYPARTS);
    expect(daypartsForShift({ shiftStartTime: '06:00', shiftEndTime: '06:00' })).toBe(DEFAULT_DAYPARTS);
    expect(daypartsForShift({ shiftStartTime: '08:00', shiftEndTime: '02:00' })).toBe(DEFAULT_DAYPARTS);
  });

  it('splits an evening venue into four slots of its opening hours', () => {
    const parts = daypartsForShift({ shiftStartTime: '17:00', shiftEndTime: '05:59' });
    expect(parts.map((p) => `${p.name} ${p.start}-${p.end}`)).toEqual([
      'Opening 17:00-20:00',
      'Early night 20:00-00:00',
      'Late night 00:00-03:00',
      'Closing 03:00-06:00',
      'Outside opening hours 06:00-17:00',
    ]);
  });

  it('only shows the outside-hours row when something sold then', () => {
    const dayparts = daypartsForShift({ shiftStartTime: '17:00', shiftEndTime: '05:59' });
    const at = (hour: number) => order(hour, [line('gin', 'Gin', 'DRINK', 1, 5000)]);
    const quiet = buildSalesReport({ orders: [at(22)], voids: [], catalog: [], staffNames: new Map(), dayparts });
    expect(quiet.dayparts.map((d) => d.name)).not.toContain('Outside opening hours');
    const stray = buildSalesReport({ orders: [at(22), at(12)], voids: [], catalog: [], staffNames: new Map(), dayparts });
    expect(stray.dayparts.find((d) => d.name === 'Outside opening hours')!.orders).toBe(1);
  });
});

describe('buildSalesReport taxes', () => {
  const base = { catalog: [], voids: [], staffNames: new Map<string, string>() };

  it('totals VAT, entertainment tax and service charge from the amounts stored on each order', () => {
    const report = buildSalesReport({
      ...base,
      orders: [
        order(12, [line('rice', 'Mains', 'FOOD', 1, 10000)], { vatAmount: 750, entertainmentTaxAmount: 500, serviceChargeAmount: 1000 }),
        order(13, [line('rice', 'Mains', 'FOOD', 1, 4000)], { discountAmount: 1000, vatAmount: 225 }),
        order(14, [line('rice', 'Mains', 'FOOD', 1, 2000)]),
      ],
    });
    expect(report.taxes).toEqual({
      vat: { amount: 975, orders: 2, taxableSales: 13000 },
      entertainmentTax: { amount: 500, orders: 1, taxableSales: 10000 },
      serviceCharge: { amount: 1000, orders: 1, taxableSales: 10000 },
      totalTax: 1475,
      vatReturned: 0,
      vatAfterReturns: 975,
    });
  });

  it('reports zeros when nothing was charged', () => {
    const report = buildSalesReport({ ...base, orders: [order(12, [line('rice', 'Mains', 'FOOD', 1, 500)])] });
    expect(report.taxes.totalTax).toBe(0);
    expect(report.taxes.vat).toEqual({ amount: 0, orders: 0, taxableSales: 0 });
  });
});

describe('buildCustomerDebt', () => {
  const at = (day: number) => new Date(2026, 10, day, 12);
  const customers = [
    { id: 'a', name: 'Ada', phone: '0801', balance: -5000, creditLimit: 10000 },
    { id: 'b', name: 'Bayo', phone: null, balance: -12000, creditLimit: 10000 },
    { id: 'c', name: 'Chi', phone: null, balance: 300, creditLimit: 0 },
    { id: 'd', name: 'Dayo', phone: null, balance: 800, creditLimit: 0 },
  ];

  it('lists only customers who put something on account in the period, not older debtors', () => {
    const d = buildCustomerDebt(customers, [{ customerId: 'a', balanceBefore: -1000, balanceAfter: -5000, createdAt: at(3) }]);
    expect(d.customers.map((c) => c.name)).toEqual(['Ada']);
    expect(d).toMatchObject({ totalOwed: 5000, owingCount: 1, overLimitCount: 0, addedInPeriod: 4000, repaidInPeriod: 0 });
  });

  it('flags customers over their credit limit', () => {
    const d = buildCustomerDebt(customers, [{ customerId: 'b', balanceBefore: 0, balanceAfter: -12000, createdAt: at(3) }]);
    expect(d.customers[0]).toMatchObject({ name: 'Bayo', owed: 12000, overLimit: true });
    expect(d.overLimitCount).toBe(1);
  });

  it('counts only the overdrawn part of a purchase and only the debt part of a top-up', () => {
    const d = buildCustomerDebt(customers, [
      { customerId: 'a', balanceBefore: 200, balanceAfter: -800, createdAt: at(3) }, // 200 prepaid spent, 800 on account
      { customerId: 'a', balanceBefore: -800, balanceAfter: -5000, createdAt: at(4) }, // 4200 more
      { customerId: 'a', balanceBefore: -5000, balanceAfter: -4500, createdAt: at(5) }, // 500 repaid
      { customerId: 'c', balanceBefore: -700, balanceAfter: 300, createdAt: at(5) }, // only repaid: not listed
      { customerId: 'd', balanceBefore: 1000, balanceAfter: 800, createdAt: at(6) }, // prepaid spend, no debt
    ]);
    expect(d.customers).toHaveLength(1);
    expect(d.customers[0]).toMatchObject({ name: 'Ada', addedInPeriod: 5000, repaidInPeriod: 500, owed: 5000 });
    expect(d.customers[0].lastRepaidAt).toEqual(at(5));
    expect(d).toMatchObject({ addedInPeriod: 5000, repaidInPeriod: 500 });
  });
});

describe('buildSalesReport returns', () => {
  const base = {
    orders: [],
    voids: [],
    catalog: [],
    staffNames: new Map<string, string>(),
  };

  it('takes returns off sales, and their VAT off VAT, without touching gross sales', () => {
    const r = buildSalesReport({ ...base, returns: [{ amount: 3225, vat: 225 }, { amount: 1075, vat: 75 }] });
    expect(r.headline.grossSales).toBe(0);
    expect(r.headline.returns).toBe(4000);
    expect(r.headline.netSalesAfterReturns).toBe(-4000);
    expect(r.taxes.vatReturned).toBe(300);
    expect(r.controls.returns).toEqual({ amount: 4300, net: 4000, vat: 300, count: 2 });
  });

  it('takes refunds of earlier days off the money collected, by method', () => {
    const r = buildSalesReport({ ...base, refundPayments: [{ method: 'CASH', amount: -3225 }] });
    expect(r.payments.total).toBe(-3225);
    expect(r.payments.methods).toEqual([expect.objectContaining({ method: 'CASH', amount: -3225 })]);
  });
});
