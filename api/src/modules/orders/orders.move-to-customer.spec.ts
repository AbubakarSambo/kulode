import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { splitPaidOrderCharges } from './order-charges';

const ORG = 'org-1';
const ORDER = 'order-1';
const FROM = 'customer-from';
const TO = 'customer-to';
const USER = 'manager-1';
const PAID_AT = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

// A bar tab: 1 pitcher, 2 bottles at ₦950,000, with 7.5% VAT and 2.5% service charge.
function paidOrder(overrides: object = {}) {
  return {
    id: ORDER,
    organizationId: ORG,
    status: 'CLOSED_PAID',
    customerId: FROM,
    tableId: 'table-1',
    waiterId: 'waiter-1',
    createdById: 'waiter-1',
    source: 'Dine In',
    notes: null,
    subtotal: 1909500,
    vatAmount: 143212.5,
    entertainmentTaxAmount: 0,
    serviceChargeAmount: 47737.5,
    deliveryFee: 0,
    total: 2100450,
    amountPaid: 2100450,
    discountAmount: 0,
    memberDiscountAmount: 0,
    vatApplied: true,
    entertainmentTaxApplied: false,
    serviceChargeApplied: true,
    closedAt: PAID_AT,
    createdAt: PAID_AT,
    items: [
      { id: 'pitcher', itemName: 'Pitcher', quantity: 1, unitPrice: 9500, amount: 9500, loyaltyRewardId: null },
      { id: 'bottle', itemName: 'Bottle', quantity: 2, unitPrice: 950000, amount: 1900000, loyaltyRewardId: null },
    ],
    payments: [{ id: 'pay-1', paymentMethod: 'WALLET', amount: 2100450, notes: null, paymentDate: PAID_AT, createdAt: PAID_AT }],
    ...overrides,
  };
}

function setup(order = paidOrder()) {
  const tx = {
    idempotencyKey: { create: jest.fn(), update: jest.fn() },
    customer: {
      findFirst: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve({ id: where.id, name: where.id === TO ? 'Right Customer' : 'Wrong Customer' }),
      ),
    },
    walletTransaction: { findMany: jest.fn().mockResolvedValue([{ id: 'debit-1' }]) },
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn().mockResolvedValue({ id: 'order-new' }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'order-new' }),
      // loyalty credit: nothing to credit
      findUnique: jest.fn().mockResolvedValue(null),
    },
    orderItem: { update: jest.fn(), create: jest.fn() },
    payment: { update: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'pay-new' }) },
  };
  const prisma = {
    order: { findFirst: jest.fn().mockResolvedValue(order) },
    organization: { findUnique: jest.fn().mockResolvedValue({ creditSaleApproval: false }) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const wallet = { credit: jest.fn(), debit: jest.fn() };
  const service = new OrdersService(prisma as never, {} as never, wallet as never, {} as never, {} as never, {} as never, {} as never);
  return { service, prisma, tx, wallet };
}

const dto = (over: object = {}) => ({
  items: [{ itemId: 'bottle', quantity: 1 }],
  toCustomerId: TO,
  reason: 'His bottle',
  clientRequestId: '11111111-1111-4111-8111-111111111111',
  ...over,
});

describe('splitPaidOrderCharges', () => {
  it('splits charges so the two orders add up to the original to the kobo', () => {
    const { kept, moved } = splitPaidOrderCharges(
      { subtotal: 1909500, vatAmount: 143212.5, entertainmentTaxAmount: 0, serviceChargeAmount: 47737.5, deliveryFee: 0 },
      950000,
    );
    expect(moved).toMatchObject({ subtotal: 950000, vatAmount: 71250, serviceChargeAmount: 23750, total: 1045000 });
    expect(kept.total + moved.total).toBe(2100450);
  });

  it('keeps odd kobo and the delivery fee on the original order', () => {
    const { kept, moved } = splitPaidOrderCharges(
      { subtotal: 1000, vatAmount: 75, entertainmentTaxAmount: 0, serviceChargeAmount: 0, deliveryFee: 500 },
      333.33,
    );
    expect(Math.round((kept.total + moved.total) * 100)).toBe(157500);
    expect(moved.total).toBe(Math.round((333.33 + moved.vatAmount) * 100) / 100);
  });
});

describe('OrdersService.moveItemsToCustomer', () => {
  it('moves one bottle: new paid order on the sale day, wallet refund and charge for the same amount', async () => {
    const { service, tx, wallet } = setup();
    await service.moveItemsToCustomer(ORG, ORDER, USER, dto(), ['MANAGER']);

    // Original order shrinks to the pitcher and one bottle.
    expect(tx.order.updateMany.mock.calls[0][0].data).toMatchObject({ subtotal: 959500, total: 1055450, amountPaid: 1055450 });
    // New order for the right customer, dated when the sale happened.
    expect(tx.order.create.mock.calls[0][0].data).toMatchObject({
      customerId: TO,
      status: 'CLOSED_PAID',
      total: 1045000,
      amountPaid: 1045000,
      closedAt: PAID_AT,
      createdAt: PAID_AT,
      tableId: 'table-1',
    });
    // Half the line splits off; the rest stays.
    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'bottle' },
      data: { quantity: { decrement: 1 }, amount: { decrement: 950000 } },
    });
    expect(tx.orderItem.create.mock.calls[0][0].data).toMatchObject({ orderId: 'order-new', quantity: 1, amount: 950000 });
    // Payments: original shrinks, new one on the same day.
    expect(tx.payment.update.mock.calls[0][0].data.amount).toBe(1055450);
    expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({ amount: 1045000, paymentMethod: 'WALLET', createdAt: PAID_AT });
    // Wallets: refund one customer, charge the other, same amount.
    expect(wallet.credit.mock.calls[0][2]).toBe(FROM);
    expect(wallet.credit.mock.calls[0][4]).toMatchObject({ amount: 1045000, type: 'REFUND', paymentId: 'pay-1' });
    expect(wallet.debit.mock.calls[0][2]).toBe(TO);
    expect(wallet.debit.mock.calls[0][4]).toMatchObject({ amount: 1045000, type: 'ORDER_DEBIT', orderId: 'order-new', paymentId: 'pay-new' });
  });

  it('moves a whole line by re-pointing the item', async () => {
    const { service, tx } = setup();
    await service.moveItemsToCustomer(ORG, ORDER, USER, dto({ items: [{ itemId: 'pitcher' }] }), ['MANAGER']);
    expect(tx.orderItem.update).toHaveBeenCalledWith({ where: { id: 'pitcher' }, data: { orderId: 'order-new' } });
    expect(tx.orderItem.create).not.toHaveBeenCalled();
  });

  it.each([
    ['not paid', paidOrder({ status: 'OPEN' }), dto()],
    ['older than 30 days', paidOrder({ closedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) }), dto()],
    ['has a discount', paidOrder({ discountAmount: 100 }), dto()],
    ['paid partly in cash', paidOrder({ payments: [{ id: 'p', paymentMethod: 'CASH', amount: 2100450 }] }), dto()],
    ['every item selected', paidOrder(), dto({ items: [{ itemId: 'pitcher' }, { itemId: 'bottle' }] })],
    ['more than on the order', paidOrder(), dto({ items: [{ itemId: 'bottle', quantity: 3 }] })],
    ['same customer', paidOrder(), dto({ toCustomerId: FROM })],
  ])('refuses when %s', async (_label, order, request) => {
    const { service, wallet } = setup(order);
    await expect(service.moveItemsToCustomer(ORG, ORDER, USER, request, ['MANAGER'])).rejects.toThrow(BadRequestException);
    expect(wallet.debit).not.toHaveBeenCalled();
  });

  it('stops if the order changed since it was read', async () => {
    const { service, tx, wallet } = setup();
    tx.order.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.moveItemsToCustomer(ORG, ORDER, USER, dto(), ['MANAGER'])).rejects.toThrow('just changed');
    expect(wallet.debit).not.toHaveBeenCalled();
  });
});
