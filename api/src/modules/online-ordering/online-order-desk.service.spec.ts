import { BadRequestException, Logger } from '@nestjs/common';
import { OnlineOrderDeskService } from './online-order-desk.service';

const ORDER_ID = 'a3f9b2c1-0000-4000-8000-000000000000';

describe('OnlineOrderDeskService', () => {
  const checkout = {
    id: 'c1',
    organizationId: 'org1',
    orderId: ORDER_ID,
    status: 'PAID',
    fulfilment: 'PICKUP',
    customerName: 'Ada',
    customerPhone: '+2348031234511',
    chargeAmount: 10355,
    paidAmount: 10355,
    organization: { name: 'Living Room', phone: '08031234567' },
  };
  const prisma = {
    onlineOrder: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    payment: { deleteMany: jest.fn() },
    order: { update: jest.fn() },
    $transaction: jest.fn(),
  };
  const orders = { declineOnlineOrder: jest.fn() };
  const whatsapp = { sendCustomerTemplate: jest.fn() };
  const paystack = { createRefund: jest.fn(), onRefund: jest.fn() };
  const printing = { dispatchDocketsForNewItems: jest.fn() };
  const desk = new OnlineOrderDeskService(prisma as never, orders as never, whatsapp as never, paystack as never, printing as never);

  beforeAll(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  beforeEach(() => {
    jest.resetAllMocks();
    prisma.onlineOrder.findFirst.mockResolvedValue(checkout);
    prisma.onlineOrder.updateMany.mockResolvedValue({ count: 1 });
    whatsapp.sendCustomerTemplate.mockResolvedValue({});
    prisma.$transaction.mockImplementation((run: (tx: unknown) => unknown) => run(prisma));
    prisma.onlineOrder.findUniqueOrThrow.mockResolvedValue({ reference: 'ONL-1', orderId: ORDER_ID });
    prisma.payment.deleteMany.mockResolvedValue({ count: 1 });
  });

  it('tells the guest once an order is accepted', async () => {
    await expect(desk.accept('org1', 'c1', 'u1')).resolves.toEqual({ notified: true });
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledWith({
      organizationId: 'org1',
      toPhone: '+2348031234511',
      templateName: 'online_order_confirmed_v1',
      bodyValues: ['Ada', 'Living Room', '#A3F9B2C1', 'NGN 10,355'],
    });
  });

  it('prints the docket, with the guest note, only when the order is accepted', async () => {
    prisma.onlineOrder.findFirst.mockResolvedValue({ ...checkout, deliveryAreaName: null, notes: 'No ice' });
    (prisma as any).orderItem = { findMany: jest.fn().mockResolvedValue([{ id: 'i1', menuItemId: 'm1', itemName: 'Mojito', quantity: 2, notes: null }]) };
    await desk.accept('org1', 'c1', 'u1');
    await new Promise((r) => setImmediate(r));
    expect(printing.dispatchDocketsForNewItems).toHaveBeenCalledWith(
      'org1',
      expect.objectContaining({ id: ORDER_ID, heading: 'ONLINE PICKUP - Ada\nNOTE: No ice' }),
      [expect.objectContaining({ itemName: 'Mojito', quantity: 2 })],
    );
  });

  it('prints nothing when another till got there first, or a printer fails', async () => {
    prisma.onlineOrder.updateMany.mockResolvedValue({ count: 0 });
    await expect(desk.accept('org1', 'c1', 'u1')).rejects.toThrow(BadRequestException);
    expect(printing.dispatchDocketsForNewItems).not.toHaveBeenCalled();

    prisma.onlineOrder.updateMany.mockResolvedValue({ count: 1 });
    (prisma as any).orderItem = { findMany: jest.fn().mockResolvedValue([{ id: 'i1', itemName: 'Mojito', quantity: 1 }]) };
    printing.dispatchDocketsForNewItems.mockRejectedValue(new Error('printer offline'));
    await expect(desk.accept('org1', 'c1', 'u1')).resolves.toEqual({ notified: true });
  });

  it('sends nothing when another till got there first', async () => {
    prisma.onlineOrder.updateMany.mockResolvedValue({ count: 0 });
    await expect(desk.accept('org1', 'c1', 'u1')).rejects.toThrow(BadRequestException);
    expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
  });

  it('keeps the acceptance when WhatsApp fails, and says so', async () => {
    whatsapp.sendCustomerTemplate.mockRejectedValue(new Error('template not approved'));
    await expect(desk.accept('org1', 'c1', 'u1')).resolves.toEqual({ notified: false });
  });

  it('says "out for delivery" rather than "ready" for a delivery', async () => {
    prisma.onlineOrder.findFirst.mockResolvedValue({ ...checkout, fulfilment: 'DELIVERY' });
    await desk.markReady('org1', 'c1');
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].templateName).toBe('online_order_out_for_delivery_v1');
  });

  it("declines through the orders service, then tells the guest", async () => {
    const actor = { id: 'u1', roles: ['SUPERVISOR'] };
    await desk.decline('org1', 'c1', actor, ' Out of stock ');
    expect(orders.declineOnlineOrder).toHaveBeenCalledWith('org1', ORDER_ID, actor, 'Online order declined: Out of stock');
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues).toEqual([
      'Ada',
      'Living Room',
      '#A3F9B2C1',
      'NGN 10,355',
      '08031234567',
    ]);
  });

  it('tells nobody if the void is refused', async () => {
    orders.declineOnlineOrder.mockRejectedValue(new BadRequestException('Order was already closed or cancelled'));
    await expect(desk.decline('org1', 'c1', { id: 'u1', roles: [] })).rejects.toThrow(/already closed/);
    expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
  });

  it('takes a refunded payment out of the takings, only for a voided order', async () => {
    await desk.markRefunded('org1', 'c1', 'u1');
    expect(prisma.payment.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', orderId: ORDER_ID, paystackReference: 'ONL-1', order: { status: 'CANCELLED' } },
    });
    expect(prisma.order.update).toHaveBeenCalledWith({ where: { id: ORDER_ID }, data: { amountPaid: 0 } });
  });

  it('has no payment to remove for a held payment that never became an order', async () => {
    prisma.onlineOrder.findUniqueOrThrow.mockResolvedValue({ reference: 'ONL-1', orderId: null });
    await desk.markRefunded('org1', 'c1', 'u1');
    expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
  });

  describe('automatic refunds', () => {
    const owed = { id: 'c1', organizationId: 'org1', reference: 'ONL-1' };
    const held = { ...owed, status: 'NEEDS_REVIEW', refundedAt: null, refundRequestedAt: new Date(), paidAmount: 10355 };

    beforeEach(() => {
      prisma.onlineOrder.findMany.mockResolvedValue([owed]);
      prisma.onlineOrder.findUnique.mockResolvedValue(held);
    });

    it('asks Paystack as soon as an order is declined', async () => {
      prisma.onlineOrder.findFirst.mockResolvedValue({ ...checkout, reference: 'ONL-1' });
      await desk.decline('org1', 'c1', { id: 'u1', roles: [] });
      expect(paystack.createRefund).toHaveBeenCalledWith('ONL-1');
    });

    it('asks only once when something else has already claimed it', async () => {
      prisma.onlineOrder.updateMany.mockResolvedValue({ count: 0 });
      await desk.sendPendingRefunds();
      expect(paystack.createRefund).not.toHaveBeenCalled();
    });

    it("keeps Paystack's reason on the order when it refuses", async () => {
      jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      paystack.createRefund.mockRejectedValue(new BadRequestException('Insufficient balance'));
      await desk.sendPendingRefunds();
      expect(prisma.onlineOrder.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { refundError: 'Insufficient balance' } });
    });

    it.each([
      ['flat', { transaction_reference: 'ONL-1', amount: '1035500' }],
      ['nested', { transaction: { reference: 'ONL-1' }, amount: 1035500 }],
    ])('takes the payment out of takings once processed (%s reference)', async (_shape, data) => {
      await desk.handleRefundEvent('refund.processed', data);
      expect(prisma.payment.deleteMany).toHaveBeenCalled();
    });

    it('does not call a part refund done', async () => {
      await desk.handleRefundEvent('refund.processed', { transaction_reference: 'ONL-1', amount: 100 });
      expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
      expect(prisma.onlineOrder.update.mock.calls[0][0].data.refundError).toMatch(/part/);
    });

    it('flags a failed refund for a person', async () => {
      await desk.handleRefundEvent('refund.failed', { transaction_reference: 'ONL-1' });
      expect(prisma.onlineOrder.update.mock.calls[0][0].data.refundError).toBe('Paystack could not complete the refund');
    });

    it('leaves an order that is still going ahead alone', async () => {
      prisma.onlineOrder.findUnique.mockResolvedValue({ ...held, status: 'PAID' });
      await desk.handleRefundEvent('refund.processed', { transaction_reference: 'ONL-1' });
      expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
    });
  });

  it("alerts each of the owner's numbers when no alert number is set, even if one fails", async () => {
    const now = new Date('2026-12-10T12:00:00Z');
    prisma.onlineOrder.findMany.mockResolvedValue([
      {
        ...checkout,
        paidAt: new Date(now.getTime() - 6 * 60_000),
        organization: { name: 'Living Room', ownerWhatsappPhone: '08090000000, 08090000001', onlineOrderingSettings: { alertPhone: null } },
      },
    ]);
    whatsapp.sendCustomerTemplate.mockRejectedValueOnce(new Error('bad number'));
    await expect(desk.alertUnaccepted(now)).resolves.toBe(1);
    expect(whatsapp.sendCustomerTemplate.mock.calls.map((c) => c[0].toPhone)).toEqual(['08090000000', '08090000001']);
    expect(whatsapp.sendCustomerTemplate.mock.calls[1][0].bodyValues).toEqual(['#A3F9B2C1', 'Living Room', '6']);
  });
});
