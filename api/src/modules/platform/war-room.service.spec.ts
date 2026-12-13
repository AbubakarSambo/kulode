import { PrismaService } from '../prisma/prisma.service';
import { WarRoomService } from './war-room.service';

const now = new Date('2026-12-12T12:00:00Z');

const org = (over: Record<string, unknown>) => ({
  id: 'org-1',
  name: 'Venue',
  createdAt: new Date('2026-09-10T00:00:00Z'),
  enabledModules: 'POS',
  planTier: 'PRO',
  subscriptionStatus: 'ACTIVE',
  isGrandfathered: false,
  trialEndDate: null,
  subscriptionEndDate: new Date('2027-06-01T00:00:00Z'),
  printAgentToken: null,
  printAgentLastSeenAt: null,
  ...over,
});

describe('WarRoomService', () => {
  it('adds up today, spreads payments into monthly revenue, and leaves never-started sign-ups off the table', async () => {
    const prisma = {
      organization: {
        findMany: jest.fn().mockResolvedValue([
          org({ id: 'paying', name: 'Paying' }),
          org({ id: 'free', name: 'Free', isGrandfathered: true }),
          org({ id: 'stalled', name: 'Stalled', subscriptionStatus: 'TRIALING', createdAt: new Date('2026-12-01T00:00:00Z') }),
        ]),
      },
      order: {
        groupBy: jest.fn().mockResolvedValue(
          ['paying', 'free'].map((organizationId) => ({
            organizationId,
            _min: { createdAt: new Date('2026-09-15T10:00:00Z') },
            _max: { createdAt: new Date('2026-12-12T11:30:00Z') },
          })),
        ),
      },
      invoice: { groupBy: jest.fn().mockResolvedValue([]) },
      subscriptionPayment: {
        findMany: jest.fn().mockResolvedValue([
          { organizationId: 'paying', amount: 120000, billingPeriod: 'ANNUAL' },
          // An older payment, which the newer one above replaces.
          { organizationId: 'paying', amount: 30000, billingPeriod: 'MONTHLY' },
        ]),
      },
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([
          { organizationId: 'paying', day: '2026-12-12', orders: 4, sales: 4000, ordersByNow: 4, salesByNow: 4000 },
          { organizationId: 'paying', day: '2026-12-05', orders: 9, sales: 9000, ordersByNow: 2, salesByNow: 2000 },
          { organizationId: 'free', day: '2026-12-12', orders: 1, sales: 500, ordersByNow: 1, salesByNow: 500 },
        ])
        .mockResolvedValueOnce([]),
    };

    const result = await new WarRoomService(prisma as unknown as PrismaService).getWarRoom(now);

    expect(result.summary).toMatchObject({
      ordersToday: 5,
      salesToday: 4500,
      ordersSameTimeLastWeek: 2,
      salesSameTimeLastWeek: 2000,
      venuesTradingNow: 2,
      mrr: 10000,
      payingCount: 1,
      usingWithoutPayingCount: 1,
    });
    expect(result.venues.map((v) => v.id)).toEqual(['paying', 'free']);
    expect(result.venues[0].sparkline).toHaveLength(14);
    expect(result.venues[0].sparkline[13]).toBe(4);
    expect(result.attention).toContainEqual(expect.objectContaining({ organizationId: 'stalled', kind: 'STALLED_SIGNUP' }));
  });
});
