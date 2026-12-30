import { PosDashboardService, previousComparableRange } from './pos-dashboard.service';

const at = (iso: string) => new Date(iso);

describe('previousComparableRange', () => {
  // An 08:00 → 02:00 business day, as applyShiftHours builds it for "Today".
  const todayStart = at('2026-10-23T08:00:00.000Z');
  const todayEnd = at('2026-10-24T02:00:00.000Z');

  it('compares today-so-far with yesterday up to the same time of day', () => {
    const prev = previousComparableRange(todayStart, todayEnd, at('2026-10-23T14:00:00.000Z'));
    expect(prev.startDate.toISOString()).toBe('2026-10-22T08:00:00.000Z');
    expect(prev.endDate.toISOString()).toBe('2026-10-22T14:00:00.000Z');
  });

  it('compares a finished business day with the whole previous business day', () => {
    const prev = previousComparableRange(todayStart, todayEnd, at('2026-10-24T09:00:00.000Z'));
    expect(prev.startDate.toISOString()).toBe('2026-10-22T08:00:00.000Z');
    expect(prev.endDate.toISOString()).toBe('2026-10-23T02:00:00.000Z');
  });

  it('steps a week back by seven days', () => {
    const prev = previousComparableRange(at('2026-10-11T00:00:00.000Z'), at('2026-10-17T23:59:59.000Z'), at('2026-10-23T12:00:00.000Z'));
    expect(prev.startDate.toISOString()).toBe('2026-10-04T00:00:00.000Z');
    expect(prev.endDate.toISOString()).toBe('2026-10-10T23:59:59.000Z');
  });

  it('never ends before it starts when now is before the period opens', () => {
    const prev = previousComparableRange(todayStart, todayEnd, at('2026-10-23T06:00:00.000Z'));
    expect(prev.endDate.getTime()).toBe(prev.startDate.getTime());
  });
});

describe('getTodayTakings', () => {
  type Agg = { _count: number; _sum: { total: number | null } };
  const setup = (paid: Agg, open: Agg, showTakingsStrip = true, returned: number | null = null) => {
    const prisma = {
      organization: {
        findUnique: jest.fn().mockResolvedValue({ shiftStartTime: '08:00', shiftEndTime: '02:00', showTakingsStrip }),
      },
      order: { aggregate: jest.fn().mockResolvedValueOnce(paid).mockResolvedValueOnce(open) },
      saleReturn: { aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: returned } }) },
    };
    return { prisma, service: new PosDashboardService(prisma as never) };
  };

  it('splits the day into paid and still-open order totals', async () => {
    const { service } = setup({ _count: 3, _sum: { total: 15000 } }, { _count: 2, _sum: { total: 4500 } });
    const result = await service.getTodayTakings('org-1');
    if (!result.enabled) throw new Error('expected enabled');
    expect(result.paid).toEqual({ count: 3, amount: 15000 });
    expect(result.open).toEqual({ count: 2, amount: 4500 });
    expect(result.total).toBe(19500);
  });

  it("takes goods returned today off today's paid total", async () => {
    const { service } = setup({ _count: 3, _sum: { total: 15000 } }, { _count: 0, _sum: { total: null } }, true, 3225);
    const result = await service.getTodayTakings('org-1');
    if (!result.enabled) throw new Error('expected enabled');
    expect(result.paid.amount).toBe(11775);
  });

  it('counts awaiting-payment orders as open, by when they were created, scoped to the branch', async () => {
    const { prisma, service } = setup({ _count: 0, _sum: { total: null } }, { _count: 0, _sum: { total: null } });
    const result = await service.getTodayTakings('org-1');
    if (!result.enabled) throw new Error('expected enabled');
    const [paidCall, openCall] = prisma.order.aggregate.mock.calls.map((c) => c[0].where);
    expect(paidCall).toMatchObject({ organizationId: 'org-1', status: 'CLOSED_PAID', closedAt: { gte: result.period.startDate } });
    expect(openCall).toMatchObject({ organizationId: 'org-1', createdAt: { gte: result.period.startDate } });
    expect(openCall.status.in).toEqual(['OPEN', 'IN_KITCHEN', 'READY', 'CLOSED_UNPAID']);
    expect(result.total).toBe(0);
  });

  it("returns no figures at all when the org hasn't turned the strip on", async () => {
    const { prisma, service } = setup({ _count: 3, _sum: { total: 15000 } }, { _count: 2, _sum: { total: 4500 } }, false);
    expect(await service.getTodayTakings('org-1')).toEqual({ enabled: false });
    expect(prisma.order.aggregate).not.toHaveBeenCalled();
  });
});

describe('walletCreditForOrdersClosed', () => {
  it('sums only the part of each wallet charge that went below zero, skipping reversed charges', async () => {
    const prisma = {
      walletTransaction: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            { id: 'd1', amount: -30000, balanceBefore: 10000 }, // ₦20k on credit
            { id: 'd2', amount: -5000, balanceBefore: 50000 }, // covered by balance
            { id: 'd3', amount: -8000, balanceBefore: 0 }, // reversed, ignored
          ])
          .mockResolvedValueOnce([{ reference: 'd3' }]),
      },
    };
    const service = new PosDashboardService(prisma as never);
    const credit = await (service as any).walletCreditForOrdersClosed('org-1', at('2026-11-01T00:00:00Z'), at('2026-11-02T00:00:00Z'));
    expect(credit).toBe(20000);
  });
});

describe('payment breakdown on the sales card', () => {
  const service = new PosDashboardService({} as never);
  const build = (service as any).buildPaymentBreakdown.bind(service);
  const row = (paymentMethod: string, amount: number, count: number) => ({ paymentMethod, _sum: { amount }, _count: count });

  it('splits money received into paid and other, takes wallet credit out of paid, and reports comps and owed separately', () => {
    const result = build(
      [row('Card (MP)', 100000, 4), row('Cash', 20000, 3), row('WALLET', 50000, 2), row('Cheque', 7000, 1)],
      12000, // over-balance part of wallet charges
      { _sum: { amount: 30000 }, _count: 5 }, // complimentary
      9000, // still owed on unpaid orders
    );
    expect(result.paid).toEqual({ count: 9, amount: 158000 }); // 100k + 20k + 50k wallet - 12k credit
    expect(result.other).toEqual({ count: 1, amount: 7000 });
    expect(result.complimentary).toEqual({ count: 5, amount: 30000 });
    expect(result.owed).toEqual({ amount: 21000, onWalletCredit: 12000 });
  });

  it('has no complimentary line when the org has no complimentary types', () => {
    expect(build([row('Cash', 1000, 1)], 0, null, 0).complimentary).toEqual({ count: 0, amount: 0 });
  });
});

describe('outstandingNow on the sales card', () => {
  it('reports unpaid bills and customer wallet debt as one balance that ignores the period', async () => {
    const zero = { _count: 0, _sum: { total: null, amountPaid: null, amount: null } };
    const prisma = {
      paymentType: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { aggregate: jest.fn().mockResolvedValue(zero), groupBy: jest.fn().mockResolvedValue([]) },
      order: {
        aggregate: jest
          .fn()
          .mockResolvedValueOnce(zero) // closed paid in period
          .mockResolvedValueOnce(zero) // closed unpaid in period
          .mockResolvedValueOnce(zero) // open now
          .mockResolvedValueOnce({ _count: 2, _sum: { total: 10000, amountPaid: 2500 } }), // unpaid, all time
      },
      customer: { aggregate: jest.fn().mockResolvedValue({ _count: 3, _sum: { walletBalance: -4000 } }) },
      walletTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      orderItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new PosDashboardService(prisma as never);
    jest
      .spyOn(service as never, 'getDateRange')
      .mockResolvedValue({ startDate: at('2026-10-01T00:00:00.000Z'), endDate: at('2026-10-31T23:59:59.000Z') } as never);

    const box = await service.getSalesBox('org-1', {} as never);

    expect(box.outstandingNow).toEqual({
      unpaidBills: { count: 2, amount: 7500 },
      walletDebt: { count: 3, amount: 4000 },
      total: 11500,
    });
    // Only active customers below zero, scoped to the org.
    expect(prisma.customer.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', isActive: true, walletBalance: { lt: 0 } } }),
    );
  });
});

describe('US dollar items on the dashboard', () => {
  it('totals dollars beside naira and leaves dollar-only orders out of the naira average', async () => {
    const zero = { _count: 0, _sum: { total: null, amountPaid: null, amount: null } };
    const line = (orderId: string, quantity: number, total: number) => ({ orderId, quantity, usdUnitPrice: 20, order: { total } });
    const prisma = {
      organization: { findUnique: jest.fn().mockResolvedValue({}) },
      paymentType: { findMany: jest.fn().mockResolvedValue([]) },
      payment: {
        aggregate: jest.fn().mockResolvedValueOnce({ _count: 6, _sum: { amount: 60000 } }).mockResolvedValue(zero),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      order: {
        aggregate: jest.fn().mockResolvedValueOnce({ _count: 8, _sum: { total: 60000 } }).mockResolvedValue(zero),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      orderItem: {
        findMany: jest
          .fn()
          // a: two dollar-only lines. b: one dollar-only. c: dollars on a bill that also has naira.
          .mockResolvedValueOnce([line('a', 1, 0), line('a', 2, 0), line('b', 1, 0), line('c', 1, 5000)])
          .mockResolvedValueOnce([line('d', 1, 0)]),
      },
      customer: { aggregate: jest.fn().mockResolvedValue({ _count: 0, _sum: { walletBalance: null } }) },
      walletTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    const service = new PosDashboardService(prisma as never);

    const summary = await service.getSummary('org-1', { period: 'TODAY' } as never);

    expect(summary.usd).toEqual({ total: 100, orderCount: 3, dollarOnlyOrderCount: 2, openTotal: 20 });
    expect(summary.avgOrderValue).toBe(10000); // 60,000 over the 6 orders charged in naira
  });
});

describe('getSummary top items', () => {
  it('counts retail lines, which have a product and no menu item', async () => {
    const row = { id: 'inv-1', menuItemId: null, name: 'Panadol', quantity: '4', revenue: '2000', orders: 3 };
    const prisma = {
      organization: { findUnique: jest.fn().mockResolvedValue(null) },
      order: { groupBy: jest.fn().mockResolvedValue([]) },
      $queryRaw: jest.fn().mockResolvedValueOnce([row]).mockResolvedValue([]),
    };
    const service = new PosDashboardService(prisma as never);
    jest.spyOn(service as never, 'getSalesBox' as never).mockResolvedValue({ period: { startDate: new Date(), endDate: new Date() }, orderCount: 3, sales: { total: 2000 }, usd: { dollarOnlyOrderCount: 0 } } as never);

    const result = await service.getSummary('org-1', {} as never);

    expect(result.topItems).toEqual([{ id: 'inv-1', menuItemId: null, name: 'Panadol', quantity: 4, revenue: 2000, orders: 3 }]);
    const sql = prisma.$queryRaw.mock.calls[0][0].join('?');
    expect(sql).toContain('LEFT JOIN inventory_items');
    expect(sql).not.toMatch(/\n\s+JOIN menu_items/);
  });
});
