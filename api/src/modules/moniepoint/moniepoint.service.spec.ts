import { createHmac } from 'crypto';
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
    organization: { findFirst: jest.fn().mockResolvedValue({ id: ORG }), findUnique: jest.fn().mockResolvedValue({ createCustomersFromTransfers: false }) },
    moniepointSender: { createMany: jest.fn() },
    order: { findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    payment: { create: jest.fn(), findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    paymentType: { findFirst: jest.fn().mockResolvedValue(null) },
    restaurantTable: { update: jest.fn() },
    moniepointUnreconciledTransfer: {
      findFirst: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(),
      create: jest.fn(),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 't-1', status: 'RESOLVED' }),
    },
    moniepointReferenceClaim: { createMany: jest.fn().mockResolvedValue({ count: 1 }), deleteMany: jest.fn() },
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

  describe('a delivery with a status we do not recognise', () => {
    it('logs the amount and reference, without the sender details, and records nothing', async () => {
      const { service, prisma } = build();
      const log = jest.spyOn(service['logger'], 'log').mockImplementation(() => undefined);
      const body = JSON.stringify({
        eventType: 'V1_POS_TRANSFER_TRANSACTION',
        data: {
          transactionStatus: 'COMPLETED',
          responseCode: '20000',
          responseMessage: 'SOMETHING ELSE',
          amount: 1269000,
          transactionReference: 'REF-1',
          businessId: 42,
          metaData: JSON.stringify({ customerName: 'A GUEST' }),
        },
      });

      await service.processIncomingWebhook(body, '', '', '');

      const logged = log.mock.calls.map((c) => String(c[0])).join('\n');
      expect(logged).toContain('amountKobo=1269000 ref=REF-1 businessId=42');
      expect(logged).not.toContain('A GUEST');
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(prisma.moniepointUnreconciledTransfer.create).not.toHaveBeenCalled();
    });
  });

  describe('the same transaction delivered more than once', () => {
    const delivery = (overrides: Record<string, unknown> = {}) =>
      JSON.stringify({
        eventType: 'V1_POS_TRANSFER_TRANSACTION',
        data: {
          transactionStatus: 'COMPLETED',
          responseCode: '20000',
          responseMessage: 'APPROVED',
          amount: 1269000,
          transactionReference: 'REF-1',
          businessId: 42,
          ...overrides,
        },
      });
    const openOrder = { id: ORDER, total: 12690, amountPaid: 0, tableId: null, source: 'Dine In', table: null };

    it('closes the order on COMPLETED / 20000 / APPROVED', async () => {
      const { service, prisma } = build();
      prisma.order.findMany.mockResolvedValue([openOrder]);

      await expect(service.processIncomingWebhook(delivery(), '', '', '')).resolves.toMatchObject({ reconciled: true });
      expect(prisma.payment.create.mock.calls[0][0].data).toMatchObject({ amount: 12690, moniepointReference: 'REF-1' });
    });

    it.each([
      ['a payment already has the reference', (p: ReturnType<typeof createMockPrisma>) => p.payment.findFirst.mockResolvedValue({ id: 'pay-1' })],
      ['it is already waiting for review', (p: ReturnType<typeof createMockPrisma>) => p.moniepointUnreconciledTransfer.findFirst.mockResolvedValue({ id: 't-1' })],
      ['another delivery is processing it', (p: ReturnType<typeof createMockPrisma>) => p.moniepointReferenceClaim.createMany.mockResolvedValue({ count: 0 })],
    ])('records nothing when %s', async (_name, arrange) => {
      const { service, prisma } = build();
      prisma.order.findMany.mockResolvedValue([openOrder]);
      arrange(prisma);

      await expect(service.processIncomingWebhook(delivery(), '', '', '')).resolves.toMatchObject({ reason: 'Already processed' });
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(prisma.moniepointUnreconciledTransfer.create).not.toHaveBeenCalled();
    });

    it('releases the claim when recording fails, so a retry can get through', async () => {
      const { service, prisma } = build();
      prisma.order.findMany.mockResolvedValue([openOrder]);
      prisma.payment.create.mockRejectedValue(new Error('db down'));

      await expect(service.processIncomingWebhook(delivery(), '', '', '')).rejects.toThrow('db down');
      expect(prisma.moniepointReferenceClaim.deleteMany).toHaveBeenLastCalledWith({ where: { organizationId: ORG, reference: 'REF-1' } });
    });
  });

  describe('verifyWebhookSignature', () => {
    it('signs id, timestamp and body joined with a double underscore', () => {
      const { service } = build();
      const signature = createHmac('sha256', 'secret').update('id-1__123__{}').digest('base64');

      expect(service.verifyWebhookSignature('{}', 'id-1', '123', signature, 'secret').valid).toBe(true);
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

  describe('a webhook for an order already closed by hand', () => {
    const webhook = (amountNaira: number) =>
      JSON.stringify({
        eventType: 'V1_POS_TRANSFER',
        data: { transactionStatus: 'SUCCESSFUL', amount: amountNaira * 100, businessId: 1120783, transactionReference: 'AP_TRSF|1|abc', metaData: '{"customerName":"A GUEST"}' },
      });
    const handPayment = { id: 'pay-1', orderId: ORDER, paymentMethod: 'Monipoint Transfer', createdAt: new Date(), order: { source: 'Dine In', table: { name: 'C4' } } };

    it('links to the one hand-recorded payment for that amount from the last 15 minutes, adding nothing', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([handPayment]);

      const result = await service.processIncomingWebhook(webhook(38657.5), '', '', '');

      expect(result).toMatchObject({ reconciled: true, reason: 'Already recorded by hand' });
      const where = prisma.payment.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ organizationId: ORG, isAutoRecorded: false, moniepointReference: null, amount: { gte: 38656.5, lte: 38658.5 } });
      expect(where.paymentMethod.notIn).toEqual(expect.arrayContaining(['MONIEPOINT_TRANSFER', 'MONIEPOINT_POS', 'WALLET', 'PAYSTACK']));
      const ageMs = Date.now() - where.createdAt.gte.getTime();
      expect(ageMs).toBeGreaterThanOrEqual(15 * 60 * 1000 - 1000);
      expect(ageMs).toBeLessThanOrEqual(15 * 60 * 1000 + 1000);

      expect(prisma.payment.updateMany.mock.calls[0][0]).toEqual({ where: { id: 'pay-1', moniepointReference: null }, data: { moniepointReference: 'AP_TRSF|1|abc' } });
      expect(prisma.moniepointUnreconciledTransfer.create.mock.calls[0][0].data).toMatchObject({
        status: 'RESOLVED',
        resolutionType: 'ORDER',
        resolvedOrderId: ORDER,
        senderMetadata: { customerName: 'A GUEST' },
      });
      expect(prisma.payment.create).not.toHaveBeenCalled();
      expect(prisma.order.updateMany).not.toHaveBeenCalled();
    });

    it('changes a hand payment recorded as Cash to Moniepoint Transfer, keeping what the cashier picked', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([{ ...handPayment, paymentMethod: 'Cash' }]);

      await service.processIncomingWebhook(webhook(38657.5), '', '', '');

      expect(prisma.payment.updateMany.mock.calls[0][0].data).toEqual({
        moniepointReference: 'AP_TRSF|1|abc',
        paymentMethod: 'MONIEPOINT_TRANSFER',
        originalPaymentMethod: 'Cash',
      });
      expect(prisma.moniepointUnreconciledTransfer.create.mock.calls[0][0].data.resolutionNotes).toContain('changed from Cash');
    });

    it('changes a hand payment recorded as a card type to Moniepoint Transfer when Moniepoint says transfer', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([{ ...handPayment, paymentMethod: 'Card (MP)' }]);

      await service.processIncomingWebhook(webhook(38657.5), '', '', '');

      expect(prisma.payment.updateMany.mock.calls[0][0].data).toMatchObject({ paymentMethod: 'MONIEPOINT_TRANSFER', originalPaymentMethod: 'Card (MP)' });
    });

    it('leaves a hand payment alone when its type is a complimentary one', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([{ ...handPayment, paymentMethod: 'Cash' }]);
      prisma.paymentType.findFirst.mockResolvedValue({ isComplimentary: true });

      await service.processIncomingWebhook(webhook(38657.5), '', '', '');

      expect(prisma.payment.updateMany.mock.calls[0][0].data).toEqual({ moniepointReference: 'AP_TRSF|1|abc' });
    });

    it('queues it as before when two hand-closed orders fit', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([handPayment, { ...handPayment, id: 'pay-2' }]);

      await service.processIncomingWebhook(webhook(10575), '', '', '');

      expect(prisma.payment.updateMany).not.toHaveBeenCalled();
      expect(prisma.moniepointUnreconciledTransfer.create.mock.calls[0][0].data).toMatchObject({ matchReason: 'No matching order' });
      expect(prisma.moniepointUnreconciledTransfer.create.mock.calls[0][0].data.status).toBeUndefined();
    });

    it('queues it when the hand payment was linked by another delivery first', async () => {
      const { service, prisma } = build();
      prisma.payment.findMany.mockResolvedValue([handPayment]);
      prisma.payment.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.processIncomingWebhook(webhook(10575), '', '', '');

      expect(result).toMatchObject({ reconciled: false, reason: 'No matching order' });
      expect(prisma.moniepointUnreconciledTransfer.create).toHaveBeenCalledTimes(1);
      expect(prisma.moniepointUnreconciledTransfer.create.mock.calls[0][0].data.status).toBeUndefined();
    });

    it('does not look at hand payments when an open order owes the amount', async () => {
      const { service, prisma } = build();
      prisma.order.findMany.mockResolvedValue([{ id: ORDER, total: 10575, amountPaid: 0, tableId: null, source: 'Dine In', table: null }]);

      await service.processIncomingWebhook(webhook(10575), '', '', '');

      expect(prisma.payment.findMany).not.toHaveBeenCalled();
      expect(prisma.payment.create.mock.calls[0][0].data).toMatchObject({ paymentMethod: 'MONIEPOINT_TRANSFER', isAutoRecorded: true });
    });
  });
});
