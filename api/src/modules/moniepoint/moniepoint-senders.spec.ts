import { parseSender, saveSender, syncSenderCustomer, toDisplayName } from './moniepoint-senders';

const ORG = 'org-1';
const meta = JSON.stringify({ customerName: 'A  GUEST', customerAccountNumber: '******1234', customerBank: 'Some Bank' });

function mockPrisma({ on = true, payments = [] as { orderId: string; createdAt: Date; order?: { customerId: string | null } }[], customerId = null as string | null, active = 1 } = {}) {
  const prisma = {
    organization: { findUnique: jest.fn().mockResolvedValue({ createCustomersFromTransfers: on }) },
    moniepointSender: {
      createMany: jest.fn(),
      findFirst: jest.fn().mockResolvedValue({ payerKey: 'a guest|1234|some bank', senderName: 'A GUEST' }),
      findMany: jest.fn().mockResolvedValue([{ transactionReference: 'r2', customerId }, { transactionReference: 'r1', customerId }]),
      updateMany: jest.fn(),
    },
    payment: { findMany: jest.fn().mockResolvedValue(payments) },
    customer: { create: jest.fn().mockResolvedValue({ id: 'c-new' }), count: jest.fn().mockResolvedValue(active) },
    order: { updateMany: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  return prisma;
}

const paid = (orderId: string, at: string) => ({ orderId, createdAt: new Date(at) });

describe('parseSender', () => {
  it('keys a sender on name, last four digits and bank', () => {
    expect(parseSender(meta).payerKey).toBe('a guest|1234|some bank');
  });

  it('has no key when the payment does not say who paid', () => {
    expect(parseSender(undefined).payerKey).toBeNull();
    expect(parseSender('not json').payerKey).toBeNull();
    expect(parseSender(JSON.stringify({ institutionId: '1' })).payerKey).toBeNull();
  });
});

describe('toDisplayName', () => {
  it('capitalises the first letter of each word in an all-capitals name', () => {
    expect(toDisplayName('ADA OKE-BELLO LTD - SAVINGS')).toBe('Ada Oke-Bello Ltd - Savings');
  });

  it('leaves a name that already has small letters', () => {
    expect(toDisplayName('McDonald Ade')).toBe('McDonald Ade');
  });
});

describe('saveSender', () => {
  it('stores the amount in naira, once per reference', async () => {
    const prisma = mockPrisma();
    await saveSender(prisma as never, ORG, { transactionReference: 'r1', amount: 150000, metaData: meta }, 'TRANSFER');
    expect(prisma.moniepointSender.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ organizationId: ORG, amount: 1500, senderName: 'A GUEST', accountNumber: '******1234' })],
      skipDuplicates: true,
    });
  });
});

describe('syncSenderCustomer', () => {
  const twoDays = [paid('o1', '2026-12-01T12:00:00Z'), paid('o2', '2026-12-03T12:00:00Z')];

  it('does nothing when the business has not switched it on', async () => {
    const prisma = mockPrisma({ on: false, payments: twoDays });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('adds nobody for money that has not paid for an order', async () => {
    const prisma = mockPrisma({ payments: [] });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('adds a customer on their first order', async () => {
    const prisma = mockPrisma({ payments: [paid('o1', '2026-12-01T12:00:00Z')] });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).toHaveBeenCalledTimes(1);
  });

  it('adds nobody when staff already named the customer on the order', async () => {
    const prisma = mockPrisma({ payments: [{ ...paid('o1', '2026-12-01T12:00:00Z'), order: { customerId: 'c-regular' } }] });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).not.toHaveBeenCalled();
  });

  it('adds a tagged customer and names only paid orders that have none', async () => {
    const prisma = mockPrisma({ payments: twoDays });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create.mock.calls[0][0].data).toMatchObject({ name: 'A Guest', autoAddedAt: expect.any(Date) });
    expect(prisma.order.updateMany).toHaveBeenCalledWith({
      where: { organizationId: ORG, id: { in: ['o1', 'o2'] }, customerId: null, status: 'CLOSED_PAID' },
      data: { customerId: 'c-new' },
    });
  });

  it('uses the customer already made for this sender', async () => {
    const prisma = mockPrisma({ payments: twoDays, customerId: 'c-1' });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).not.toHaveBeenCalled();
    expect(prisma.order.updateMany.mock.calls[0][0].data).toEqual({ customerId: 'c-1' });
  });

  it('leaves a deleted customer deleted', async () => {
    const prisma = mockPrisma({ payments: twoDays, customerId: 'c-1', active: 0 });
    await syncSenderCustomer(prisma as never, ORG, 'r2');
    expect(prisma.customer.create).not.toHaveBeenCalled();
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });
});
