import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MoniepointService } from './moniepoint.service';
import { resolvePayment } from '../../common';

jest.mock('../loyalty/loyalty.earn', () => ({ creditOrderSpendSafe: jest.fn() }));

const ORG = 'org-1';
const ORDER = '11111111-1111-4111-8111-111111111111';
const USER = 'user-1';

function createMockPrisma() {
  const prisma = {
    order: { findFirst: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    payment: { create: jest.fn() },
    restaurantTable: { update: jest.fn() },
    moniepointUnreconciledTransfer: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 't-1', status: 'RESOLVED' }),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  return prisma;
}

function build() {
  const prisma = createMockPrisma();
  const inventory = { deductForOrder: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('x'.repeat(64)) } as unknown as ConfigService;
  const service = new MoniepointService(config, prisma as never, inventory as never, {} as never);
  return { service, prisma, inventory };
}

const pending = (id: string, amount: number) => ({ id, amount, status: 'PENDING_REVIEW', source: 'TRANSFER', createdAt: new Date() });

describe('resolvePayment tolerance', () => {
  it('keeps the ₦1 write-off by default', () => {
    expect(resolvePayment(26200, 26202.5).isComplete).toBe(false);
  });

  it('writes off a wider shortfall when given a wider tolerance', () => {
    expect(resolvePayment(26200, 26202.5, 50)).toEqual({ amountPaid: 26202.5, isComplete: true, writeOff: 2.5 });
    expect(resolvePayment(26100, 26202.5, 50).isComplete).toBe(false);
  });
});

describe('MoniepointService', () => {
  describe('assignUnreconciledTransfer', () => {
    it('closes the order when the payment is a few naira short of the bill', async () => {
      const { service, prisma, inventory } = build();
      prisma.moniepointUnreconciledTransfer.findFirst.mockResolvedValue(pending('t-1', 26200));
      prisma.order.findFirst.mockResolvedValue({ id: ORDER, total: 26202.5, amountPaid: 0, tableId: 'table-1' });

      await service.assignUnreconciledTransfer(ORG, 't-1', ORDER, USER);

      expect(prisma.order.updateMany.mock.calls[0][0].data).toMatchObject({ amountPaid: 26202.5, status: 'CLOSED_PAID' });
      expect(prisma.payment.create.mock.calls[0][0].data).toMatchObject({ amount: 26200, paymentMethod: 'MONIEPOINT_TRANSFER' });
      expect(inventory.deductForOrder).toHaveBeenCalled();
    });

    it('leaves the order owing when the payment is more than ₦50 short', async () => {
      const { service, prisma } = build();
      prisma.moniepointUnreconciledTransfer.findFirst.mockResolvedValue(pending('t-1', 26100));
      prisma.order.findFirst.mockResolvedValue({ id: ORDER, total: 26202.5, amountPaid: 0, tableId: null });

      await service.assignUnreconciledTransfer(ORG, 't-1', ORDER, USER);

      expect(prisma.order.updateMany.mock.calls[0][0].data).toMatchObject({ amountPaid: 26100, status: 'CLOSED_UNPAID' });
    });

    it('refuses when someone else applied the payment first', async () => {
      const { service, prisma } = build();
      prisma.moniepointUnreconciledTransfer.findFirst.mockResolvedValue(pending('t-1', 10575));
      prisma.order.findFirst.mockResolvedValue({ id: ORDER, total: 10575, amountPaid: 0, tableId: null });
      prisma.moniepointUnreconciledTransfer.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.assignUnreconciledTransfer(ORG, 't-1', ORDER, USER)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.payment.create).not.toHaveBeenCalled();
    });

    it('hands the payment back to the queue if recording it fails', async () => {
      const { service, prisma } = build();
      prisma.moniepointUnreconciledTransfer.findFirst.mockResolvedValue(pending('t-1', 10575));
      prisma.order.findFirst.mockResolvedValue({ id: ORDER, total: 10575, amountPaid: 0, tableId: null });
      prisma.payment.create.mockRejectedValue(new Error('db down'));

      await expect(service.assignUnreconciledTransfer(ORG, 't-1', ORDER, USER)).rejects.toThrow('db down');
      expect(prisma.moniepointUnreconciledTransfer.update.mock.calls[0][0].data).toMatchObject({ status: 'PENDING_REVIEW', resolvedOrderId: null });
    });
  });

  describe('suggestUnreconciledTransfersForOrder', () => {
    it('looks for pending payments within ₦50 of the balance, in this org, from the last 12 hours', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue({ total: 22442.5, amountPaid: 0, status: 'OPEN' });

      await service.suggestUnreconciledTransfersForOrder(ORG, ORDER);

      const where = prisma.moniepointUnreconciledTransfer.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ organizationId: ORG, status: 'PENDING_REVIEW', amount: { gte: 22392.5, lte: 22492.5 } });
      const ageMs = Date.now() - where.createdAt.gte.getTime();
      expect(ageMs).toBeGreaterThanOrEqual(12 * 3600 * 1000 - 1000);
      expect(ageMs).toBeLessThanOrEqual(12 * 3600 * 1000 + 1000);
    });

    it('matches a split amount, closest first, never more than the order owes', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue({ total: 30000, amountPaid: 0, status: 'OPEN' });
      prisma.moniepointUnreconciledTransfer.findMany.mockResolvedValue([pending('far', 15040), pending('near', 15000)]);

      const result = await service.suggestUnreconciledTransfersForOrder(ORG, ORDER, 15000);

      expect(prisma.moniepointUnreconciledTransfer.findMany.mock.calls[0][0].where.amount).toEqual({ gte: 14950, lte: 15050 });
      expect(result.map((r) => r.id)).toEqual(['near', 'far']);
    });

    it('drops a payment bigger than the balance plus ₦50', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue({ total: 10000, amountPaid: 0, status: 'OPEN' });
      prisma.moniepointUnreconciledTransfer.findMany.mockResolvedValue([pending('over', 10060)]);

      expect(await service.suggestUnreconciledTransfersForOrder(ORG, ORDER, 10040)).toEqual([]);
    });

    it('offers nothing for an order that is already paid', async () => {
      const { service, prisma } = build();
      prisma.order.findFirst.mockResolvedValue({ total: 10000, amountPaid: 10000, status: 'CLOSED_PAID' });

      expect(await service.suggestUnreconciledTransfersForOrder(ORG, ORDER)).toEqual([]);
      expect(prisma.moniepointUnreconciledTransfer.findMany).not.toHaveBeenCalled();
    });
  });
});
