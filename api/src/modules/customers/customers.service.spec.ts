import { CustomersService } from './customers.service';

describe('CustomersService.update', () => {
  const setup = (storedPhone: string | null) => {
    const prisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'c1', phone: storedPhone }),
        update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data })),
      },
    };
    const phoneCapture: any = { setPhone: jest.fn().mockResolvedValue({ phone: null, credited: false }) };
    return { prisma, phoneCapture, service: new CustomersService(prisma, phoneCapture) };
  };

  it('does not revalidate a number the form sent back unchanged (legacy placeholders stay editable)', async () => {
    const { service, phoneCapture, prisma } = setup('090xxxx');
    await service.update('c1', 'org-1', 'u1', { name: 'New name', phone: '090xxxx' });
    expect(phoneCapture.setPhone).not.toHaveBeenCalled();
    expect(prisma.customer.update.mock.calls[0][0].data).toEqual({ name: 'New name' });
  });

  it('routes a changed number through phone capture and never writes it directly', async () => {
    const { service, phoneCapture, prisma } = setup(null);
    await service.update('c1', 'org-1', 'u1', { name: 'N', phone: '08031234569' });
    expect(phoneCapture.setPhone).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org-1', actorId: 'u1' }), 'c1', '08031234569');
    expect(prisma.customer.update.mock.calls[0][0].data).not.toHaveProperty('phone');
  });
});

describe('CustomersService.findAll', () => {
  it('returns whether each customer is a loyalty member, so the till and list can show it', async () => {
    const prisma: any = {
      customer: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    };
    const service = new CustomersService(prisma, {} as any);
    await service.findAll('org-1', { page: 1, limit: 20 } as any);
    expect(prisma.customer.findMany.mock.calls[0][0].select).toMatchObject({ id: true, name: true, phone: true, isMember: true });
  });
});

describe('CustomersService.setMessageConsent', () => {
  const setup = (stored: { phone: string | null; messageConsentAt: Date | null } | null) => {
    const prisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue(stored && { id: 'c1', ...stored }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'c1' }),
        update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data })),
      },
    };
    return { prisma, service: new CustomersService(prisma, {} as any) };
  };

  it('records who agreed and when, without needing loyalty', async () => {
    const { service, prisma } = setup({ phone: '+2349053018005', messageConsentAt: null });
    await service.setMessageConsent('c1', 'org-1', 'u1', true);
    const data = prisma.customer.update.mock.calls[0][0].data;
    expect(data.messageConsentAt).toBeInstanceOf(Date);
    expect(data.messageConsentById).toBe('u1');
    expect(data).not.toHaveProperty('isMember');
  });

  it('keeps the original time and person when granted again', async () => {
    const { service, prisma } = setup({ phone: '+2349053018005', messageConsentAt: new Date('2026-01-01') });
    await service.setMessageConsent('c1', 'org-1', 'u2', true);
    expect(prisma.customer.update).not.toHaveBeenCalled();
  });

  it('needs a phone number to record consent', async () => {
    const { service } = setup({ phone: null, messageConsentAt: null });
    await expect(service.setMessageConsent('c1', 'org-1', 'u1', true)).rejects.toThrow('Add a phone number first');
  });

  it('withdraws consent', async () => {
    const { service, prisma } = setup({ phone: '+2349053018005', messageConsentAt: new Date() });
    await service.setMessageConsent('c1', 'org-1', 'u1', false);
    expect(prisma.customer.update.mock.calls[0][0].data).toEqual({ messageConsentAt: null, messageConsentById: null });
  });

  it('only finds customers of the same restaurant', async () => {
    const { service, prisma } = setup(null);
    await expect(service.setMessageConsent('c1', 'org-1', 'u1', true)).rejects.toThrow('Customer not found');
    expect(prisma.customer.findFirst.mock.calls[0][0].where).toEqual({ id: 'c1', organizationId: 'org-1' });
  });
});
