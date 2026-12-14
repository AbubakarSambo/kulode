import { Logger } from '@nestjs/common';
import { cleanText, isOpenAt, paymentProblem } from './online-ordering.rules';
import { OnlineOrderingService } from './online-ordering.service';

const NOW = new Date('2026-12-10T12:00:00Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

describe('online ordering rules', () => {
  const checkout = { chargeAmount: 10355.33, expiresAt: minutes(10) };
  const payment = { amount: 1035533, currency: 'NGN', paid_at: minutes(-1).toISOString() };

  it('accepts the exact amount paid in time', () => {
    expect(paymentProblem(checkout, payment, NOW)).toBeNull();
  });

  it('holds a short, foreign-currency, late or long-delayed payment', () => {
    expect(paymentProblem(checkout, { ...payment, amount: 1000000 }, NOW)).toMatch(/expected 10355.33/);
    expect(paymentProblem(checkout, { ...payment, currency: 'USD' }, NOW)).toMatch(/USD/);
    expect(paymentProblem(checkout, { ...payment, paid_at: minutes(11).toISOString() }, NOW)).toMatch(/expired/);
    expect(paymentProblem({ ...checkout, expiresAt: minutes(-60) }, { ...payment, paid_at: minutes(-90).toISOString() }, NOW)).toMatch(/too long/);
  });

  it('reads opening hours in the restaurant timezone, including past midnight', () => {
    // 12:00 UTC is 13:00 in Lagos.
    expect(isOpenAt(NOW, '13:00', '22:00', 'Africa/Lagos')).toBe(true);
    expect(isOpenAt(NOW, '09:00', '12:30', 'Africa/Lagos')).toBe(false);
    expect(isOpenAt(new Date('2026-12-10T00:30:00Z'), '18:00', '02:00', 'Africa/Lagos')).toBe(true);
    expect(isOpenAt(NOW, '18:00', '02:00', 'Africa/Lagos')).toBe(false);
  });

  it('strips printer control characters from guest text', () => {
    expect(cleanText('Ada\u001b@\u001dV\u0000 \n Obi')).toBe('Ada @ V Obi');
  });
});

describe('OnlineOrderingService.sweep', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  function setup(due: { id: string; reference: string; expiresAt: Date }[]) {
    const prisma: any = {
      onlineOrder: {
        findMany: jest.fn().mockResolvedValue(due),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
    };
    const paystack: any = { getTransaction: jest.fn().mockResolvedValue(null) };
    const service = new OnlineOrderingService(prisma, paystack);
    const confirm = jest.spyOn(service, 'confirmPayment').mockResolvedValue({ success: true });
    return { prisma, paystack, service, confirm };
  }

  it('confirms a payment the webhook never delivered', async () => {
    const { service, paystack, confirm, prisma } = setup([{ id: '1', reference: 'ONL-1', expiresAt: minutes(30) }]);
    const transaction = { status: 'success', amount: 100 };
    paystack.getTransaction.mockResolvedValue(transaction);

    await expect(service.sweep(NOW)).resolves.toEqual({ checked: 1, recovered: 1 });
    expect(confirm).toHaveBeenCalledWith('ONL-1', transaction, NOW);
    expect(prisma.onlineOrder.updateMany).not.toHaveBeenCalled();
  });

  it('expires only unpaid checkouts whose window has passed', async () => {
    const { service, confirm, prisma } = setup([
      { id: 'old', reference: 'ONL-old', expiresAt: minutes(-1) },
      { id: 'new', reference: 'ONL-new', expiresAt: minutes(20) },
    ]);

    await service.sweep(NOW);

    expect(confirm).not.toHaveBeenCalled();
    expect(prisma.onlineOrder.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.onlineOrder.updateMany).toHaveBeenCalledWith({
      where: { id: 'old', status: 'AWAITING_PAYMENT' },
      data: { status: 'EXPIRED' },
    });
  });

  it('carries on when one checkout fails', async () => {
    const { service, paystack } = setup([
      { id: 'bad', reference: 'bad', expiresAt: minutes(30) },
      { id: 'good', reference: 'good', expiresAt: minutes(30) },
    ]);
    paystack.getTransaction.mockImplementation(async (ref: string) => {
      if (ref === 'bad') throw new Error('boom');
      return { status: 'success' };
    });

    await expect(service.sweep(NOW)).resolves.toEqual({ checked: 2, recovered: 1 });
  });
});

describe('OnlineOrderingService new-order alert', () => {
  const checkout = { id: 'c1', organizationId: 'org1', fulfilment: 'DELIVERY', total: 10355 };
  const setup = (org: Record<string, unknown>) => {
    const prisma: any = { organization: { findUniqueOrThrow: jest.fn().mockResolvedValue(org) } };
    const whatsapp: any = { sendCustomerTemplate: jest.fn().mockResolvedValue({}) };
    const service = new OnlineOrderingService(prisma, {} as any, undefined, whatsapp) as any;
    return { service, whatsapp };
  };

  it("messages every owner number when none is set for online orders, even if one fails", async () => {
    const { service, whatsapp } = setup({ name: 'Living Room', ownerWhatsappPhone: '0801, 0802', onlineOrderingSettings: null });
    jest.spyOn(service.logger, 'warn').mockImplementation(() => undefined);
    whatsapp.sendCustomerTemplate.mockRejectedValueOnce(new Error('bad number'));
    await service.tellStaff(checkout, 'a3f9b2c1-0000');
    expect(whatsapp.sendCustomerTemplate.mock.calls.map((c: any[]) => c[0].toPhone)).toEqual(['0801', '0802']);
    expect(whatsapp.sendCustomerTemplate.mock.calls[1][0].bodyValues).toEqual(['#A3F9B2C1', 'Living Room', 'delivery', 'NGN 10,355']);
  });

  it('uses the online orders number when there is one', async () => {
    const { service, whatsapp } = setup({ name: 'L', ownerWhatsappPhone: '0801', onlineOrderingSettings: { alertPhone: '0909' } });
    await service.tellStaff(checkout, 'a3f9b2c1-0000');
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].toPhone).toBe('0909');
  });
});
