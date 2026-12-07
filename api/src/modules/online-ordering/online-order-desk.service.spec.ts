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
    onlineOrder: { findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    payment: { deleteMany: jest.fn() },
    order: { update: jest.fn() },
    $transaction: jest.fn(),
  };
  const orders = { cancel: jest.fn() };
  const whatsapp = { sendCustomerTemplate: jest.fn() };
  const desk = new OnlineOrderDeskService(prisma as never, orders as never, whatsapp as never);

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

  it("declines through the till's void, then tells the guest", async () => {
    const actor = { id: 'u1', roles: ['SUPERVISOR'] };
    await desk.decline('org1', 'c1', actor, ' Out of stock ');
    expect(orders.cancel).toHaveBeenCalledWith('org1', ORDER_ID, actor, undefined, 'Online order declined: Out of stock');
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues).toEqual([
      'Ada',
      'Living Room',
      '#A3F9B2C1',
      'NGN 10,355',
      '08031234567',
    ]);
  });

  it('tells nobody if the void is refused', async () => {
    orders.cancel.mockRejectedValue(new BadRequestException('Order was already closed or cancelled'));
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
