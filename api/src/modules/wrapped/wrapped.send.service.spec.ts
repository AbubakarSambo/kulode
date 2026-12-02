import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { WrappedSendService } from './wrapped.send.service';

const ORG = { id: 'org-1', name: 'The Courtyard', phoneCountry: 'NG', isTestAccount: false, wrappedEnabled: true, ownerWhatsappPhone: null, posMode: 'RESTAURANT' };
const data = { year: 2026, firstName: 'Ada', visits: 5 };

const diner = (id: string, o: Record<string, unknown> = {}) => ({
  id: `row-${id}`,
  organizationId: 'org-1',
  customerId: id,
  year: 2026,
  token: `tok-${id}`,
  data,
  revokedAt: null,
  sendStatus: null,
  customer: { id, name: `Diner ${id}`, phone: '08031298465', messageConsentAt: new Date() },
  ...o,
});

function setup(opts: { enabled?: boolean; org?: Record<string, unknown>; rows?: ReturnType<typeof diner>[]; userPhone?: string | null } = {}) {
  const prisma = {
    organization: { findUnique: jest.fn().mockResolvedValue({ ...ORG, ...opts.org }) },
    customerWrapped: {
      findMany: jest.fn().mockResolvedValue(opts.rows ?? []),
      findUnique: jest.fn().mockResolvedValue(diner('a')),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      update: jest.fn().mockResolvedValue({}),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ phone: opts.userPhone ?? null }) },
  };
  const whatsapp = { sendCustomerTemplate: jest.fn().mockResolvedValue({ providerMessageId: 'wamid.1' }) };
  const config = {
    get: jest.fn((key: string) =>
      ({ 'whatsapp.wrappedMessagesEnabled': opts.enabled ?? true, 'whatsapp.wrappedTemplateName': 'year_in_review_v1', 'resend.frontendUrl': 'https://app.tarione.com' })[key],
    ),
  };
  const service = new WrappedSendService(prisma as never, whatsapp as never, config as never);
  return { service, prisma, whatsapp };
}

describe('WrappedSendService', () => {
  describe('preview', () => {
    it('counts each group so the owner approves a number', async () => {
      const { service } = setup({
        rows: [
          diner('ready'),
          diner('sent', { sendStatus: 'SENT' }),
          diner('queued', { sendStatus: 'PENDING' }),
          diner('nophone', { customer: { id: 'nophone', name: 'N', phone: null, messageConsentAt: new Date() } }),
          diner('noconsent', { customer: { id: 'noconsent', name: 'C', phone: '08031298465', messageConsentAt: null } }),
          diner('off', { revokedAt: new Date() }),
        ],
      });
      await expect(service.preview('org-1', 2026)).resolves.toMatchObject({
        sendingEnabled: true, testAccount: false, ready: 1, alreadySent: 1, queued: 1, noPhone: 1, noConsent: 1, revoked: 1,
      });
    });
  });

  describe('queueAll', () => {
    it('queues only the ready diners', async () => {
      const { service, prisma } = setup({ rows: [diner('ready'), diner('sent', { sendStatus: 'SENT' }), diner('off', { revokedAt: new Date() })] });
      await expect(service.queueAll('org-1', 2026)).resolves.toEqual({ year: 2026, queued: 1 });
      expect(prisma.customerWrapped.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: ['row-ready'] }, organizationId: 'org-1' }, data: expect.objectContaining({ sendStatus: 'PENDING' }) }),
      );
    });

    it('sends nothing while WhatsApp sending is switched off', async () => {
      const { service, prisma } = setup({ enabled: false, rows: [diner('a')] });
      await expect(service.queueAll('org-1', 2026)).rejects.toThrow("isn't switched on");
      expect(prisma.customerWrapped.updateMany).not.toHaveBeenCalled();
    });

    it('never messages a demo or test business', async () => {
      const { service, prisma } = setup({ org: { isTestAccount: true }, rows: [diner('a')] });
      await expect(service.queueAll('org-1', 2026)).rejects.toThrow('never message customers');
      expect(prisma.customerWrapped.updateMany).not.toHaveBeenCalled();
    });

    it('needs Year in review switched on first', async () => {
      const { service } = setup({ org: { wrappedEnabled: false } });
      await expect(service.queueAll('org-1', 2026)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('is for restaurants only', async () => {
      const { service } = setup({ org: { posMode: 'RETAIL' } });
      await expect(service.queueAll('org-1', 2026)).rejects.toThrow('restaurants');
    });
  });

  describe('sendOne', () => {
    it('sends the link with the template and marks it sent', async () => {
      const { service, prisma, whatsapp } = setup({ rows: [diner('a')] });
      await expect(service.sendOne('org-1', 'a', 2026)).resolves.toEqual({ customerId: 'a', status: 'SENT' });
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledWith({
        organizationId: 'org-1',
        toPhone: '+2348031298465',
        templateName: 'year_in_review_v1',
        bodyValues: ['Ada', '2026 in review', 'The Courtyard', 'https://app.tarione.com/wrapped/tok-a'],
      });
      expect(prisma.customerWrapped.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sendStatus: 'SENT', providerMessageId: 'wamid.1' }) }));
    });

    it('can send again to someone already sent', async () => {
      const { service, whatsapp } = setup({ rows: [diner('a', { sendStatus: 'SENT' })] });
      await service.sendOne('org-1', 'a', 2026);
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['no consent', { customer: { id: 'a', name: 'A', phone: '08031298465', messageConsentAt: null } }, 'not agreed'],
      ['no number', { customer: { id: 'a', name: 'A', phone: null, messageConsentAt: new Date() } }, 'No valid phone'],
      ['turned off', { revokedAt: new Date() }, 'turned off'],
    ])('refuses a diner with %s', async (_name, override, message) => {
      const { service, whatsapp } = setup({ rows: [diner('a', override)] });
      await expect(service.sendOne('org-1', 'a', 2026)).rejects.toThrow(message);
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
    });

    it('records a failure and says so', async () => {
      const { service, prisma, whatsapp } = setup({ rows: [diner('a')] });
      whatsapp.sendCustomerTemplate.mockRejectedValue(new Error('template not approved'));
      await expect(service.sendOne('org-1', 'a', 2026)).rejects.toThrow('template not approved');
      expect(prisma.customerWrapped.update).toHaveBeenCalledWith(expect.objectContaining({ data: { sendStatus: 'FAILED', sendError: 'template not approved' } }));
    });
  });

  describe('sendTest', () => {
    it('lets a demo business send to any number you type, and never records it against the diner', async () => {
      const { service, prisma, whatsapp } = setup({ org: { isTestAccount: true } });
      await expect(service.sendTest('org-1', 'user-1', 'a', '0803 129 8465', 2026)).resolves.toEqual({ customerId: 'a', sentTo: 'you' });
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledWith(expect.objectContaining({ toPhone: '+2348031298465' }));
      expect(prisma.customerWrapped.update).not.toHaveBeenCalled();
    });

    it("lets a real restaurant send to the user's own number", async () => {
      const { service, whatsapp } = setup({ userPhone: '08031298465' });
      await service.sendTest('org-1', 'user-1', 'a', '+2348031298465', 2026);
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    });

    it('lets a real restaurant send to its owner WhatsApp number', async () => {
      const { service, whatsapp } = setup({ org: { ownerWhatsappPhone: '07012948305' } });
      await service.sendTest('org-1', 'user-1', 'a', '07012948305', 2026);
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    });

    it('accepts any number from a comma-separated owner WhatsApp list', async () => {
      const { service, whatsapp } = setup({ org: { ownerWhatsappPhone: '08031298465, 07012948305' } });
      await service.sendTest('org-1', 'user-1', 'a', '07012948305', 2026); // the second number in the list
      await service.sendTest('org-1', 'user-1', 'a', '0803 129 8465', 2026); // the first, typed with spaces
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(2);
    });

    it('still refuses a number that is not in the list', async () => {
      const { service, whatsapp } = setup({ org: { ownerWhatsappPhone: '08031298465, 07012948305' } });
      await expect(service.sendTest('org-1', 'user-1', 'a', '08055538172', 2026)).rejects.toBeInstanceOf(ForbiddenException);
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
    });

    it('copes with semicolons, line breaks and stray blanks in the list', async () => {
      const { service, whatsapp } = setup({ org: { ownerWhatsappPhone: ' 08031298465 ;\n07012948305,, ' } });
      await service.sendTest('org-1', 'user-1', 'a', '07012948305', 2026);
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    });

    it('refuses a real restaurant sending a test to a stranger', async () => {
      const { service, whatsapp } = setup({ userPhone: '08031298465' });
      await expect(service.sendTest('org-1', 'user-1', 'a', '08055538172', 2026)).rejects.toBeInstanceOf(ForbiddenException);
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
    });

    it('refuses a real restaurant when the user has no number on file', async () => {
      const { service } = setup({ userPhone: null });
      await expect(service.sendTest('org-1', 'user-1', 'a', '08031298465', 2026)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rejects something that is not a phone number', async () => {
      const { service } = setup({ org: { isTestAccount: true } });
      await expect(service.sendTest('org-1', 'user-1', 'a', '123', 2026)).rejects.toThrow('valid phone');
    });

    it('does nothing while sending is switched off', async () => {
      const { service, whatsapp } = setup({ enabled: false, org: { isTestAccount: true } });
      await expect(service.sendTest('org-1', 'user-1', 'a', '08031298465', 2026)).rejects.toThrow("isn't switched on");
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
    });
  });
});
