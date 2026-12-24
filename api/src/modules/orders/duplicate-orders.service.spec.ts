import { DuplicateOrdersService } from './duplicate-orders.service';

const now = new Date();
const paid = (over: Record<string, unknown> = {}) => ({
  id: 'dup',
  organizationId: 'org',
  status: 'CLOSED_PAID',
  total: 100,
  customerId: null,
  createdAt: now,
  closedAt: now,
  payments: [{ id: 'p1', amount: 100, paymentMethod: 'CARD', recordedById: 'u', reference: null, notes: null, createdAt: now }],
  onlineOrder: null,
  _count: { saleReturns: 0 },
  ...over,
});

function setup(duplicate: any, original: any, extra: { debits?: any[]; movements?: any[] } = {}) {
  const tx: any = {
    $queryRaw: jest.fn(),
    order: {
      findFirst: jest.fn(({ where }) => Promise.resolve(where.id === 'dup' ? duplicate : original)),
      update: jest.fn(),
    },
    walletTransaction: {
      findMany: jest.fn(({ where }) => Promise.resolve(where.type === 'ORDER_DEBIT' ? (extra.debits ?? []) : [])),
    },
    stockMovement: { findMany: jest.fn().mockResolvedValue(extra.movements ?? []), create: jest.fn() },
    inventoryItem: { update: jest.fn().mockResolvedValue({ onHandQuantity: 10 }) },
    orderItem: { findMany: jest.fn().mockResolvedValue([]) },
    payment: { deleteMany: jest.fn() },
  };
  const prisma: any = { $transaction: jest.fn((fn) => fn(tx)) };
  const wallet: any = { credit: jest.fn() };
  return { tx, wallet, service: new DuplicateOrdersService(prisma, wallet) };
}

const run = (s: DuplicateOrdersService, originalId = 'orig') => s.voidDuplicate('org', 'dup', 'boss', originalId, 'entered twice');

describe('DuplicateOrdersService', () => {
  it('voids the duplicate, keeps a copy of its payment and takes it off the books', async () => {
    const { tx, service } = setup(paid(), paid({ id: 'orig' }));
    await run(service);
    const { data } = tx.order.update.mock.calls[0][0];
    expect(data).toMatchObject({ status: 'CANCELLED', amountPaid: 0, duplicateOfId: 'orig' });
    expect(data.voidedPayments).toEqual([expect.objectContaining({ id: 'p1', amount: 100, paymentMethod: 'CARD' })]);
    expect(tx.payment.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'dup', organizationId: 'org' } });
  });

  it('gives back wallet charges and stock', async () => {
    const { tx, wallet, service } = setup(paid(), paid({ id: 'orig' }), {
      debits: [{ id: 'd1', customerId: 'c', amount: -100 }],
      movements: [{ inventoryItemId: 'i', quantity: -2 }],
    });
    await run(service);
    expect(wallet.credit).toHaveBeenCalledWith(tx, 'org', 'c', 'boss', expect.objectContaining({ amount: 100, type: 'REFUND', reference: 'd1' }));
    expect(tx.inventoryItem.update).toHaveBeenCalledWith({ where: { id: 'i' }, data: { onHandQuantity: { increment: 2 } } });
  });

  it.each([
    ['unpaid duplicate', paid({ status: 'CLOSED_UNPAID' }), paid({ id: 'orig' })],
    ['old order', paid({ closedAt: new Date(Date.now() - 31 * 864e5) }), paid({ id: 'orig' })],
    ['online order', paid({ onlineOrder: { id: 'o' } }), paid({ id: 'orig' })],
    ['bank-confirmed payment', paid({ payments: [{ moniepointReference: 'm' }] }), paid({ id: 'orig' })],
    ['sale with returns', paid({ _count: { saleReturns: 1 } }), paid({ id: 'orig' })],
    ['voided original', paid(), paid({ id: 'orig', status: 'CANCELLED' })],
    ['different total', paid(), paid({ id: 'orig', total: 90 })],
    ['original from another day', paid(), paid({ id: 'orig', createdAt: new Date(Date.now() - 25 * 36e5) })],
  ])('refuses: %s', async (_name, duplicate, original) => {
    const { tx, service } = setup(duplicate, original);
    await expect(run(service)).rejects.toThrow();
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.payment.deleteMany).not.toHaveBeenCalled();
  });

  it('refuses an order as its own duplicate', async () => {
    const { service } = setup(paid(), paid());
    await expect(run(service, 'dup')).rejects.toThrow('itself');
  });
});
