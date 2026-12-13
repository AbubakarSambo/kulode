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
    expect(prisma.customer.update.mock.calls[0][0].data).toEqual({ messageConsentAt: null, messageConsentById: null, messageConsentBatchId: null });
  });

  it('only finds customers of the same restaurant', async () => {
    const { service, prisma } = setup(null);
    await expect(service.setMessageConsent('c1', 'org-1', 'u1', true)).rejects.toThrow('Customer not found');
    expect(prisma.customer.findFirst.mock.calls[0][0].where).toEqual({ id: 'c1', organizationId: 'org-1' });
  });
});

describe('CustomersService bulk consent', () => {
  const setup = (customers: { id: string; phone: string }[]) => {
    const prisma: any = {
      organization: { findUniqueOrThrow: jest.fn().mockResolvedValue({ phoneCountry: 'NG', phoneBlocklist: [] }) },
      customer: {
        findMany: jest.fn().mockResolvedValue(customers),
        updateMany: jest.fn(async ({ where }: any) => ({ count: where.id?.in?.length ?? 3 })),
        count: jest.fn().mockResolvedValue(1),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    return { prisma, service: new CustomersService(prisma, {} as any) };
  };
  const valid = [{ id: 'a', phone: '+2348055538172' }, { id: 'b', phone: '08166042391' }, { id: 'junk', phone: '08031234567' }];

  it('covers only customers with a valid number, no consent yet and no STOP', async () => {
    const { service, prisma } = setup(valid);
    const res = await service.bulkRecordConsent('org-1', 'u1', 'ALL');
    const where = prisma.customer.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ organizationId: 'org-1', messageConsentAt: null, messageOptedOutAt: null, phone: { not: null } });
    expect(where).not.toHaveProperty('wrapped');
    expect(res.recorded).toBe(2); // the made-up number is left out
    expect(prisma.customer.updateMany.mock.calls[0][0].where.id.in).toEqual(['a', 'b']);
  });

  it('regulars means customers with a Year in review link that is still on', async () => {
    const { service, prisma } = setup(valid);
    await service.bulkRecordConsent('org-1', 'u1', 'REGULARS');
    expect(prisma.customer.findMany.mock.calls[0][0].where.wrapped).toEqual({ some: { revokedAt: null } });
  });

  it('marks every consent with the batch, the owner and the time; and re-checks STOP in the write', async () => {
    const { service, prisma } = setup(valid);
    const { batchId } = await service.bulkRecordConsent('org-1', 'owner-1', 'ALL');
    const call = prisma.customer.updateMany.mock.calls[0][0];
    expect(call.data).toMatchObject({ messageConsentById: 'owner-1', messageConsentBatchId: batchId });
    expect(call.data.messageConsentAt).toBeInstanceOf(Date);
    expect(call.where).toMatchObject({ messageConsentAt: null, messageOptedOutAt: null, organizationId: 'org-1' });
  });

  it('undoes one batch only, within the restaurant', async () => {
    const { service, prisma } = setup([]);
    await service.undoBulkConsent('org-1', 'batch-1');
    expect(prisma.customer.updateMany.mock.calls[0][0]).toEqual({
      where: { organizationId: 'org-1', messageConsentBatchId: 'batch-1' },
      data: { messageConsentAt: null, messageConsentById: null, messageConsentBatchId: null },
    });
  });

  it('a personal tick replaces a bulk consent and clears an earlier STOP', async () => {
    const prisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'c1', phone: '+2348055538172', messageConsentAt: new Date(), messageConsentBatchId: 'b1' }),
        update: jest.fn(async ({ data }: any) => data),
      },
    };
    await new CustomersService(prisma, {} as any).setMessageConsent('c1', 'org-1', 'u9', true);
    expect(prisma.customer.update.mock.calls[0][0].data).toMatchObject({ messageConsentById: 'u9', messageConsentBatchId: null, messageOptedOutAt: null });
  });
});

describe('CustomersService.updateCreditLimit', () => {
  const setup = (storedLimit: number, recordedChanges = 1) => {
    const prisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'c1', creditLimit: storedLimit }),
        update: jest.fn(async ({ data }: any) => ({ id: 'c1', ...data })),
      },
      customerCreditChange: { count: jest.fn().mockResolvedValue(recordedChanges) },
    };
    const service = new CustomersService(prisma, {} as any);
    const save = async (creditLimit: number) => {
      await service.updateCreditLimit('c1', 'org-1', 'manager-1', { creditLimit });
      return prisma.customer.update.mock.calls[0][0].data.creditChanges?.create;
    };
    return { save };
  };

  it('records who changed the limit, from what and to what', async () => {
    expect(await setup(5000).save(20000)).toEqual({ organizationId: 'org-1', previousLimit: 5000, newLimit: 20000, changedById: 'manager-1' });
  });

  it('records revoking credit', async () => {
    expect(await setup(5000).save(0)).toMatchObject({ previousLimit: 5000, newLimit: 0 });
  });

  it('adds nothing when an already recorded limit is saved again', async () => {
    expect(await setup(5000).save(5000)).toBeUndefined();
  });

  it('records a manager confirming a limit that has no history', async () => {
    expect(await setup(5000, 0).save(5000)).toMatchObject({ previousLimit: 5000, newLimit: 5000, changedById: 'manager-1' });
  });

  it('adds nothing for a customer who never had credit', async () => {
    expect(await setup(0, 0).save(0)).toBeUndefined();
  });
});
