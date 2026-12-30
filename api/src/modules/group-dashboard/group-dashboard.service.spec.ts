import { GroupDashboardService } from './group-dashboard.service';

const box = (total: number, previous: number, extra: { open?: number; owed?: number; usd?: number; usdOpen?: number } = {}) => ({
  sales: { total, change: 0, paymentCount: 2 },
  previousSalesTotal: previous,
  usd: { total: extra.usd ?? 0, openTotal: extra.usdOpen ?? 0 },
  orderCount: 3,
  orderBreakdown: { open: { count: 1, amount: extra.open ?? 0 } },
  paymentBreakdown: {
    paid: { count: 2, amount: total },
    other: { count: 0, amount: 0 },
    complimentary: { count: 0, amount: 0 },
    owed: { amount: extra.owed ?? 0, onWalletCredit: 0 },
  },
});

const org = (id: string, hasSalesDashboard = true) => ({ organizationId: id, organizationName: `Org ${id}`, hasSalesDashboard });

function setup(organizations: ReturnType<typeof org>[], boxes: Record<string, ReturnType<typeof box> | Error>) {
  const auth = { getMyOrganizations: jest.fn().mockResolvedValue(organizations) };
  const dashboard = {
    getSalesBox: jest.fn(async (id: string) => {
      const result = boxes[id];
      if (result instanceof Error) throw result;
      return result;
    }),
  };
  return { auth, dashboard, service: new GroupDashboardService(auth as never, dashboard as never) };
}

describe('GroupDashboardService', () => {
  it('only totals the businesses whose dashboard the user can open', async () => {
    const { auth, dashboard, service } = setup([org('a'), org('hidden', false)], { a: box(100, 50) });
    const result = await service.getSummary('user-1', {});
    expect(auth.getMyOrganizations).toHaveBeenCalledWith('user-1');
    expect(dashboard.getSalesBox.mock.calls.map((c) => c[0])).toEqual(['a']);
    expect(result.businesses.map((b) => b.organizationId)).toEqual(['a']);
  });

  it('adds the businesses up and works the change out from the combined totals', async () => {
    const { service } = setup([org('a'), org('b')], {
      a: box(100, 200, { open: 5, owed: 10 }),
      b: box(500, 200, { open: 7, owed: 1 }),
    });
    const { totals, businesses } = await service.getSummary('user-1', {});
    // 600 against 400 — not the average of -50% and +150%
    expect(totals.sales).toEqual({ total: 600, change: 50, paymentCount: 4 });
    expect(totals).toMatchObject({ closedOrders: 6, open: { count: 2, amount: 12 }, paid: 600, owed: 11, failedCount: 0 });
    expect(businesses.map((b) => b.organizationId)).toEqual(['b', 'a']);
  });

  it('totals US dollar items apart from naira', async () => {
    const { service } = setup([org('a'), org('b')], {
      a: box(100, 100, { usd: 20, usdOpen: 5 }),
      b: box(500, 500, { usd: 40.5 }),
    });
    const { totals, businesses } = await service.getSummary('user-1', {});
    expect(totals.usd).toEqual({ total: 60.5, openTotal: 5 });
    expect(totals.sales.total).toBe(600);
    expect(businesses[0].summary?.usd).toEqual({ total: 40.5, openTotal: 0 });
  });

  it('still shows the rest when one business fails, and says the total is short', async () => {
    const { service } = setup([org('broken'), org('quiet'), org('busy')], {
      broken: new Error('boom'),
      quiet: box(0, 0),
      busy: box(900, 0),
    });
    const { totals, businesses } = await service.getSummary('user-1', {});
    expect(totals.sales.total).toBe(900);
    expect(totals.failedCount).toBe(1);
    expect(businesses.map((b) => b.organizationId)).toEqual(['busy', 'quiet', 'broken']);
    expect(businesses[2].summary).toBeNull();
  });

  it('works through more businesses than it loads at once', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const { service } = setup(ids.map((id) => org(id)), Object.fromEntries(ids.map((id) => [id, box(10, 10)])));
    const { totals, businesses } = await service.getSummary('user-1', {});
    expect(businesses).toHaveLength(7);
    expect(totals.sales.total).toBe(70);
  });
});
