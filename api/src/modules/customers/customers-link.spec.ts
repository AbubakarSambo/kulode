import { CustomersService } from './customers.service';

const ORG = 'org-1';
const added = { autoAddedAt: new Date(), phone: null, isMember: false, walletBalance: 0, _count: { walletTransactions: 0 } };
const regular = { id: 'c-real', name: 'Regular', autoAddedAt: null, phone: '+2348000000000' };

function build(source: unknown = added, target: unknown = regular) {
  const prisma = {
    customer: { findFirst: jest.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(target), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    moniepointSender: { findMany: jest.fn().mockResolvedValue([{ payerKey: 'k' }]), updateMany: jest.fn() },
    order: { updateMany: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: typeof prisma) => unknown) => fn(prisma));
  return { service: new CustomersService(prisma as never, {} as never), prisma };
}

describe('CustomersService.linkToCustomer', () => {
  it('moves orders and future transfers, and retires the added record', async () => {
    const { service, prisma } = build();
    await expect(service.linkToCustomer(ORG, 'c-auto', 'c-real')).resolves.toEqual({ id: 'c-real', name: 'Regular' });
    const move = { where: { organizationId: ORG, customerId: 'c-auto' }, data: { customerId: 'c-real' } };
    expect(prisma.order.updateMany).toHaveBeenCalledWith(move);
    expect(prisma.moniepointSender.updateMany).toHaveBeenCalledWith(move);
    expect(prisma.customer.updateMany.mock.calls[0][0].data).toEqual({ isActive: false });
  });

  it.each([
    ['was added by staff', { ...added, autoAddedAt: null }],
    ['has a phone number', { ...added, phone: '+2348000000001' }],
    ['is a loyalty member', { ...added, isMember: true }],
    ['has wallet history', { ...added, _count: { walletTransactions: 1 } }],
  ])('refuses a record that %s', async (_why, source) => {
    const { service, prisma } = build(source);
    await expect(service.linkToCustomer(ORG, 'c-auto', 'c-real')).rejects.toThrow('can be linked');
    expect(prisma.order.updateMany).not.toHaveBeenCalled();
  });

  it('refuses another unconfirmed record as the target', async () => {
    const { service } = build(added, { ...regular, autoAddedAt: new Date(), phone: null });
    await expect(service.linkToCustomer(ORG, 'c-auto', 'c-real')).rejects.toThrow('another one from a transfer');
  });

  it('cannot reach another business\'s customer', async () => {
    const { service } = build(added, null);
    await expect(service.linkToCustomer(ORG, 'c-auto', 'c-elsewhere')).rejects.toThrow('Customer not found');
  });
});
