import { BadRequestException } from '@nestjs/common';
import { SaleReturnsService } from './sale-returns.service';

const dec = (n: number) => n as any;

function setup(over: { posMode?: string; status?: string; customerId?: string | null; earlierQty?: number; payments?: any[] } = {}) {
  const order = {
    id: 'o1',
    status: over.status ?? 'CLOSED_PAID',
    customerId: over.customerId === undefined ? 'c1' : over.customerId,
    subtotal: dec(10000),
    total: dec(10750),
    deliveryFee: dec(0),
    vatAmount: dec(750),
    amountPaid: dec(10750),
    items: [
      { id: 'i1', itemName: 'Panadol', quantity: dec(2), amount: dec(6000), inventoryItemId: 'inv1', loyaltyRewardId: null },
      { id: 'i2', itemName: 'Soap', quantity: dec(1), amount: dec(4000), inventoryItemId: 'inv2', loyaltyRewardId: null },
    ],
    payments: over.payments ?? [{ paymentMethod: 'CASH', amount: dec(10750) }],
  };
  const tx: any = {
    inventoryItem: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'inv1', onHandQuantity: dec(5) },
        { id: 'inv2', onHandQuantity: dec(3) },
      ]),
      update: jest.fn(),
    },
    payment: { create: jest.fn().mockResolvedValue({ id: 'p1' }) },
    saleReturn: { create: jest.fn().mockResolvedValue({ id: 'r1', createdAt: new Date(), lines: [] }) },
    stockMovement: { create: jest.fn() },
    idempotencyKey: { create: jest.fn(), update: jest.fn() },
  };
  const prisma: any = {
    organization: { findUnique: jest.fn().mockResolvedValue({ posMode: over.posMode ?? 'RETAIL' }) },
    order: { findFirst: jest.fn().mockResolvedValue(order) },
    saleReturnLine: {
      findMany: jest.fn().mockResolvedValue(over.earlierQty ? [{ orderItemId: 'i1', quantity: dec(over.earlierQty) }] : []),
    },
    saleReturn: { aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: dec(0) } }) },
    $transaction: jest.fn((fn: any) => fn(tx)),
  };
  const orders: any = { resolveApprover: jest.fn().mockResolvedValue('boss') };
  const wallet: any = { credit: jest.fn() };
  const service = new SaleReturnsService(prisma, orders, wallet, {} as any);
  return { service, prisma, tx, orders, wallet };
}

const actor = { id: 'u1', roles: ['CASHIER'] };
const dto = (over: any = {}) => ({
  items: [{ itemId: 'i1', quantity: 1, restock: true }],
  reason: 'Wrong size',
  refundMethod: 'CASH',
  clientRequestId: '11111111-1111-1111-1111-111111111111',
  approverPin: '1234',
  ...over,
});

describe('SaleReturnsService.returnItems', () => {
  it('restocks the goods and pays the money back out of the till as a negative payment', async () => {
    const { service, tx, orders } = setup();
    const res = await service.returnItems('org', 'o1', actor, dto());
    expect(orders.resolveApprover).toHaveBeenCalledWith('org', actor, '1234');
    expect(res.refundAmount).toBe(3225);
    expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({ amount: -3225, paymentMethod: 'CASH', orderId: 'o1' });
    expect(tx.inventoryItem.update).toHaveBeenCalledWith({ where: { id: 'inv1' }, data: { onHandQuantity: 6 } });
    expect(tx.stockMovement.create.mock.calls[0][0].data).toMatchObject({ type: 'SALE_RETURNED', quantity: 1, onHandBefore: 5, onHandAfter: 6 });
    expect(tx.saleReturn.create.mock.calls[0][0].data).toMatchObject({ approvedById: 'boss', refundAmount: 3225 });
  });

  it('writes goods off without touching stock when they are not resalable', async () => {
    const { service, tx } = setup();
    await service.returnItems('org', 'o1', actor, dto({ items: [{ itemId: 'i1', quantity: 1, restock: false }] }));
    expect(tx.inventoryItem.update).not.toHaveBeenCalled();
    expect(tx.stockMovement.create.mock.calls[0][0].data).toMatchObject({ type: 'RETURN_WRITTEN_OFF', quantity: 0 });
  });

  it('store credit credits the wallet and records no payment', async () => {
    const { service, tx, wallet } = setup();
    await service.returnItems('org', 'o1', actor, dto({ refundMethod: 'WALLET' }));
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(wallet.credit).toHaveBeenCalledWith(tx, 'org', 'c1', 'u1', expect.objectContaining({ amount: 3225, type: 'REFUND' }));
  });

  it('refuses store credit when the sale has no customer', async () => {
    const { service } = setup({ customerId: null });
    await expect(service.returnItems('org', 'o1', actor, dto({ refundMethod: 'WALLET' }))).rejects.toThrow(/customer/);
  });

  it('refuses more than was sold, counting earlier returns', async () => {
    const { service } = setup({ earlierQty: 2 });
    await expect(service.returnItems('org', 'o1', actor, dto())).rejects.toThrow(/already been returned/);
  });

  it('refuses a refund method the sale was not paid by', async () => {
    const { service } = setup();
    await expect(service.returnItems('org', 'o1', actor, dto({ refundMethod: 'CARD' }))).rejects.toThrow(BadRequestException);
  });

  it('only works for retail, and only on a paid sale', async () => {
    await expect(setup({ posMode: 'RESTAURANT' }).service.returnItems('org', 'o1', actor, dto())).rejects.toThrow(/retail/);
    await expect(setup({ status: 'OPEN' }).service.returnItems('org', 'o1', actor, dto())).rejects.toThrow(/paid sale/);
  });

  it('does nothing when the approver check fails', async () => {
    const { service, orders, prisma } = setup();
    orders.resolveApprover.mockRejectedValue(new Error('APPROVAL_REQUIRED'));
    await expect(service.returnItems('org', 'o1', actor, dto({ approverPin: undefined }))).rejects.toThrow('APPROVAL_REQUIRED');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
