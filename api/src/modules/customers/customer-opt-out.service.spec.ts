import { CustomerOptOutService } from './customer-opt-out.service';

describe('CustomerOptOutService', () => {
  const setup = (rows: { id: string }[]) => {
    const prisma: any = {
      $queryRaw: jest.fn().mockResolvedValue(rows),
      customer: { updateMany: jest.fn().mockResolvedValue({ count: rows.length }) },
    };
    const whatsapp: any = { onInboundMessage: jest.fn() };
    return { prisma, whatsapp, service: new CustomerOptOutService(prisma, whatsapp) };
  };

  it('listens for customer messages', () => {
    const { service, whatsapp } = setup([]);
    service.onModuleInit();
    expect(whatsapp.onInboundMessage).toHaveBeenCalledTimes(1);
  });

  it.each(['STOP', 'stop', 'Please unsubscribe me', "don't message me again"])('withdraws consent and marks them opted out on "%s"', async (text) => {
    const { service, prisma } = setup([{ id: 'c1' }]);
    expect(await service.handleInbound('2349053018005', text)).toBe(1);
    expect(prisma.customer.updateMany.mock.calls[0][0].data).toMatchObject({
      messageConsentAt: null, messageConsentById: null, messageConsentBatchId: null,
    });
    expect(prisma.customer.updateMany.mock.calls[0][0].data.messageOptedOutAt).toBeInstanceOf(Date);
  });

  it.each(['thanks!', 'please stop by tomorrow', 'ok', ''])('ignores "%s"', async (text) => {
    const { service, prisma } = setup([{ id: 'c1' }]);
    expect(await service.handleInbound('2349053018005', text)).toBe(0);
    expect(prisma.customer.updateMany).not.toHaveBeenCalled();
  });

  it('does nothing when no customer holds that number', async () => {
    const { service, prisma } = setup([]);
    expect(await service.handleInbound('2349053018005', 'STOP')).toBe(0);
    expect(prisma.customer.updateMany).not.toHaveBeenCalled();
  });
});
