import { Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InvoiceCollectionsService } from './invoice-collections.service';
import { DEFAULT_SCHEDULE } from './invoice-collections.schedule';

const NOW = new Date('2026-12-10T10:00:00Z'); // 11:00 in Lagos, outside quiet hours
const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });

const client = (over: Record<string, unknown> = {}) => ({
  id: 'client-1',
  name: 'Emeka',
  phone: '08031234567',
  whatsappOptIn: true,
  whatsappOptedOutAt: null,
  ...over,
});

const invoice = (over: Record<string, unknown> = {}) => ({
  id: 'inv-1',
  organizationId: 'org-1',
  clientId: 'client-1',
  invoiceNumber: 'INV-0214',
  status: 'SENT',
  deletedAt: null,
  total: 250000,
  amountPaid: 0,
  shareToken: 'tok',
  dueDate: new Date('2026-12-10T00:00:00Z'),
  client: client(),
  organization: { timezone: 'Africa/Lagos' },
  ...over,
});

const collection = (over: Record<string, unknown> = {}) => ({
  invoiceId: 'inv-1',
  organizationId: 'org-1',
  state: 'REMINDING',
  stepIndex: 1,
  messagesSent: 0,
  nextActionAt: new Date('2026-12-10T08:00:00Z'),
  invoice: invoice(),
  ...over,
});

const policy = (over: Record<string, unknown> = {}) => ({
  id: 'pol-1',
  organizationId: 'org-1',
  clientId: null,
  schedule: DEFAULT_SCHEDULE,
  mode: 'AUTO',
  sendHour: 9,
  maxMessages: 4,
  paused: false,
  ...over,
});

function setup() {
  const prisma: any = {
    invoice: { findMany: jest.fn().mockResolvedValue([]) },
    invoiceCollection: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    whatsappMessage: { findUnique: jest.fn(), findFirst: jest.fn() },
    organization: { findUnique: jest.fn().mockResolvedValue({ timezone: 'Africa/Lagos' }) },
    client: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    inboundWhatsappMessage: { create: jest.fn().mockResolvedValue({}), findMany: jest.fn().mockResolvedValue([]) },
    invoiceCollectionPolicy: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    invoiceCollectionReminder: {
      create: jest.fn().mockResolvedValue({ id: 'rem-1' }),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: any) => Promise<unknown>) => fn(prisma));
  prisma.$queryRaw = jest.fn().mockResolvedValue([]);
  const whatsapp: any = { sendInvoiceReminderTemplate: jest.fn().mockResolvedValue({ providerMessageId: 'wamid.1' }) };
  const service = new InvoiceCollectionsService(prisma, whatsapp);
  return { prisma, whatsapp, service };
}

/** Wires a single due collection so processDue() reaches it. */
function withDue(prisma: any, c: any, p: any) {
  prisma.invoiceCollection.findMany.mockResolvedValue([{ invoiceId: c.invoiceId }]);
  prisma.invoiceCollection.findUnique.mockResolvedValue(c);
  prisma.invoiceCollectionPolicy.findFirst.mockImplementation(({ where }: any) =>
    Promise.resolve(where.clientId === null ? p : null),
  );
}

describe('InvoiceCollectionsService', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('processDue', () => {
    it('AUTO mode: plans the step, advances to the next one and sends', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue({
        id: 'rem-1', organizationId: 'org-1', template: 'due', invoice: invoice(),
      });

      await service.processDue(NOW);

      expect(prisma.invoiceCollectionReminder.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ invoiceId: 'inv-1', stepIndex: 1, template: 'due' }),
      });
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({
          stepIndex: 2,
          state: 'REMINDING',
          nextActionAt: new Date('2026-12-13T08:00:00.000Z'), // due date + 3 days, 09:00 Lagos
        }),
      });
      expect(whatsapp.sendInvoiceReminderTemplate).toHaveBeenCalledTimes(1);
      expect(whatsapp.sendInvoiceReminderTemplate).toHaveBeenCalledWith(
        expect.objectContaining({ toPhone: '08031234567', invoiceNumber: 'INV-0214', shareToken: 'tok', templateName: 'due' }),
      );
      expect(prisma.invoiceCollectionReminder.update).toHaveBeenCalledWith({
        where: { id: 'rem-1' },
        data: expect.objectContaining({ status: 'SENT', providerMessageId: 'wamid.1' }),
      });
      expect(prisma.invoiceCollection.updateMany).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: { messagesSent: { increment: 1 } },
      });
    });

    it('a schedule that is behind spaces the next step a day out instead of firing on the next tick', async () => {
      const { service, prisma } = setup();
      // Due 9 days ago, resumed now at step 2 (+3 days): step 3 (+7 days) is already in the past.
      const dueDate = new Date('2026-12-01T00:00:00Z');
      withDue(prisma, collection({ stepIndex: 2, invoice: invoice({ dueDate }) }), policy({ mode: 'APPROVE' }));

      await service.processDue(NOW);

      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({
          stepIndex: 3,
          state: 'REMINDING',
          nextActionAt: new Date('2026-12-11T08:00:00.000Z'), // next 09:00 Lagos, a day later
        }),
      });
    });

    it('AUTO mode: picks up a reminder planned on a tick that died before advancing, and sends it', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());
      prisma.invoiceCollectionReminder.create.mockRejectedValue(uniqueViolation());
      prisma.invoiceCollectionReminder.findFirst.mockResolvedValue({ id: 'rem-old' });
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue({
        id: 'rem-old', organizationId: 'org-1', template: 'due', invoice: invoice(),
      });

      await service.processDue(NOW);

      expect(prisma.invoiceCollectionReminder.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { invoiceId: 'inv-1', stepIndex: 1, status: 'PENDING_APPROVAL' } }),
      );
      expect(whatsapp.sendInvoiceReminderTemplate).toHaveBeenCalledTimes(1);
    });

    it('does not resend a step whose reminder was already sent or handled', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());
      prisma.invoiceCollectionReminder.create.mockRejectedValue(uniqueViolation());
      prisma.invoiceCollectionReminder.findFirst.mockResolvedValue(null); // already SENT / SKIPPED

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ stepIndex: 2 }) }),
      );
    });

    it('marks reminders stuck in SENDING for 30+ minutes as interrupted', async () => {
      const { service, prisma } = setup();
      await service.processDue(NOW);
      expect(prisma.invoiceCollectionReminder.updateMany).toHaveBeenCalledWith({
        where: { status: 'SENDING', updatedAt: { lt: new Date('2026-12-10T09:30:00Z') } },
        data: { status: 'FAILED', errorMessage: 'interrupted_while_sending' },
      });
    });

    it('APPROVE mode: plans and advances but sends nothing until the owner approves', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy({ mode: 'APPROVE' }));

      await service.processDue(NOW);

      expect(prisma.invoiceCollectionReminder.create).toHaveBeenCalledTimes(1);
      expect(prisma.invoiceCollection.update).toHaveBeenCalled();
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
    });

    it('does not send twice when the step was already planned by another run', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());
      prisma.invoiceCollectionReminder.create.mockRejectedValue(uniqueViolation());

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ stepIndex: 2 }) }),
      );
    });

    it('hands the invoice to the owner after the last step instead of looping', async () => {
      const { service, prisma } = setup();
      withDue(prisma, collection({ stepIndex: 3 }), policy({ mode: 'APPROVE' }));

      await service.processDue(NOW);

      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({ stepIndex: 4, state: 'OWNER_ATTENTION', nextActionAt: null }),
      });
    });

    it('flags the owner and sends nothing when the customer has opted out', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection({ invoice: invoice({ client: client({ whatsappOptedOutAt: new Date('2026-12-01T00:00:00Z') }) }) }), policy());

      await service.processDue(NOW);

      expect(prisma.invoiceCollectionReminder.create).not.toHaveBeenCalled();
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({ state: 'OWNER_ATTENTION', nextActionAt: null }),
      });
    });

    it.each([
      ['has no phone number', { phone: null }],
      ['has not opted in', { whatsappOptIn: false }],
    ])('sends nothing and tries again tomorrow when the customer %s', async (_label, clientOver) => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection({ invoice: invoice({ client: client(clientOver) }) }), policy());

      await service.processDue(NOW);

      expect(prisma.invoiceCollectionReminder.create).not.toHaveBeenCalled();
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: { nextActionAt: new Date('2026-12-11T10:00:00Z') },
      });
    });

    it('stops at the message cap', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection({ messagesSent: 4 }), policy({ maxMessages: 4 }));

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: 'OWNER_ATTENTION' }) }),
      );
    });

    it('defers to the next send hour during quiet hours', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());

      await service.processDue(new Date('2026-12-10T21:30:00Z')); // 22:30 Lagos

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollectionReminder.create).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: { nextActionAt: new Date('2026-12-11T08:00:00.000Z') },
      });
    });

    it('leaves businesses with a paused default policy out of the batch, so they cannot starve others', async () => {
      const { service, prisma } = setup();

      await service.processDue(NOW);

      expect(prisma.invoiceCollection.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ organization: { invoiceCollectionPolicies: { none: { clientId: null, paused: true } } } }),
        }),
      );
    });

    it('sends nothing for a paused policy', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy({ paused: true }));

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollectionReminder.create).not.toHaveBeenCalled();
    });

    it('closes an invoice that was paid before its next reminder', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection({ invoice: invoice({ status: 'PAID' }) }), policy());

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({ state: 'PAID', nextActionAt: null }),
      });
    });

    it('uses a client-specific policy over the business default', async () => {
      const { service, prisma, whatsapp } = setup();
      withDue(prisma, collection(), policy());
      prisma.invoiceCollectionPolicy.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(where.clientId === 'client-1' ? policy({ clientId: 'client-1', paused: true }) : policy()),
      );

      await service.processDue(NOW);

      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      // a paused per-customer override is looked at again in an hour, not at the front of every batch
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: { nextActionAt: new Date('2026-12-10T11:00:00Z') },
      });
    });

    it('drops queued reminders and closes collections for finished invoices on every tick', async () => {
      const { service, prisma } = setup();

      await service.processDue(NOW);

      expect(prisma.invoiceCollection.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { state: 'PAID', nextActionAt: null } }),
      );
      expect(prisma.invoiceCollectionReminder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: 'PENDING_APPROVAL' }), data: { status: 'SKIPPED' } }),
      );
    });
  });

  describe('sendReminder', () => {
    const pending = (inv = invoice()) => ({ id: 'rem-1', organizationId: 'org-1', invoice: inv });

    it('claims the reminder so a second call cannot send it again', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.updateMany.mockResolvedValue({ count: 0 }); // already claimed

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: false, reason: 'not_pending' });
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
    });

    it('skips at send time when the invoice was paid after the reminder was planned', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending(invoice({ status: 'PAID' })));

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: false, reason: 'invoice_closed' });
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollectionReminder.update).toHaveBeenCalledWith({
        where: { id: 'rem-1' },
        data: { status: 'SKIPPED', errorMessage: 'invoice_closed' },
      });
    });

    it('skips at send time when the customer opted out in the meantime', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(
        pending(invoice({ client: client({ whatsappOptedOutAt: new Date() }) })),
      );

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: false, reason: 'no_consent' });
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
    });

    it('asks for the outstanding balance, not the invoice total, on a part-paid invoice', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(
        pending(invoice({ status: 'PARTIALLY_PAID', amountPaid: 100000 })),
      );

      await service.sendReminder('rem-1');

      const { amountDue } = whatsapp.sendInvoiceReminderTemplate.mock.calls[0][0];
      expect(amountDue.replace(/[^0-9]/g, '')).toBe('15000000'); // 150,000.00
    });

    it('a bookkeeping failure after delivery never relabels the reminder as failed', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending());
      prisma.invoiceCollection.updateMany.mockRejectedValue(new Error('db blip'));

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: true });
      expect(whatsapp.sendInvoiceReminderTemplate).toHaveBeenCalledTimes(1);
      expect(prisma.invoiceCollectionReminder.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }),
      );
    });

    it('owner approval at night is held back, not sent and not consumed', async () => {
      const { service, prisma, whatsapp } = setup();
      jest.useFakeTimers().setSystemTime(new Date('2026-12-10T21:30:00Z')); // 22:30 Lagos
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending());

      const result = await service.sendReminder('rem-1');
      jest.useRealTimers();

      expect(result).toEqual({ sent: false, reason: 'quiet_hours' });
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
      expect(prisma.invoiceCollectionReminder.update).toHaveBeenCalledWith({ where: { id: 'rem-1' }, data: { status: 'PENDING_APPROVAL' } });
    });

    it('owner approval past the message cap is skipped', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending());
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(policy({ maxMessages: 2 }));
      prisma.invoiceCollection.findUnique.mockResolvedValue(collection({ messagesSent: 2 }));

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: false, reason: 'max_messages' });
      expect(whatsapp.sendInvoiceReminderTemplate).not.toHaveBeenCalled();
    });

    it('formats the due date in UTC so it cannot shift a day on a western server', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending(invoice({ dueDate: new Date('2026-03-15T00:00:00Z') })));
      await service.sendReminder('rem-1');
      expect(whatsapp.sendInvoiceReminderTemplate.mock.calls[0][0].dueDate).toBe('15 March 2026');
    });

    it('records a failure without throwing and does not count it as sent', async () => {
      const { service, prisma, whatsapp } = setup();
      prisma.invoiceCollectionReminder.findUnique.mockResolvedValue(pending());
      whatsapp.sendInvoiceReminderTemplate.mockRejectedValue(new Error('Meta rejected the template'));

      const result = await service.sendReminder('rem-1');

      expect(result).toEqual({ sent: false, reason: 'send_failed' });
      expect(prisma.invoiceCollectionReminder.update).toHaveBeenCalledWith({
        where: { id: 'rem-1' },
        data: { status: 'FAILED', errorMessage: 'Meta rejected the template' },
      });
      expect(prisma.invoiceCollection.updateMany).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { messagesSent: { increment: 1 } } }),
      );
    });
  });

  describe('owner actions', () => {
    it('approve rejects a reminder from another organization', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionReminder.findFirst.mockResolvedValue(null);

      await expect(service.approveReminder('org-2', 'rem-1')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.invoiceCollectionReminder.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'rem-1', organizationId: 'org-2' } }),
      );
    });

    it('skip only touches a pending reminder in the caller\'s organization', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionReminder.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.skipReminder('org-1', 'rem-1')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.invoiceCollectionReminder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'rem-1', organizationId: 'org-1', status: 'PENDING_APPROVAL' } }),
      );
    });
  });

  describe('policy', () => {
    it('reports the defaults, switched off, for a business that has not enabled reminders', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(null);

      const view = await service.getPolicy('org-1');

      expect(view).toEqual({ enabled: false, schedule: DEFAULT_SCHEDULE, mode: 'APPROVE', sendHour: 9, maxMessages: 4, paused: false });
    });

    it('a concurrent first save falls back to updating the policy the other request created', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'pol-9' });
      prisma.invoiceCollectionPolicy.create = jest.fn().mockRejectedValue(uniqueViolation());
      prisma.invoiceCollectionPolicy.update = jest.fn().mockResolvedValue({ mode: 'APPROVE', sendHour: 9, maxMessages: 4, paused: true, schedule: DEFAULT_SCHEDULE });

      const view = await service.upsertPolicy('org-1', { paused: true });

      expect(prisma.invoiceCollectionPolicy.update).toHaveBeenCalledWith({ where: { id: 'pol-9' }, data: { paused: true } });
      expect(view.enabled).toBe(true);
    });

    it('enrols a business on first save, starting in APPROVE mode with the default schedule', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(null);
      prisma.invoiceCollectionPolicy.create = jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ mode: 'APPROVE', sendHour: 9, maxMessages: 4, paused: false, ...data }));

      const view = await service.upsertPolicy('org-1', {});

      expect(prisma.invoiceCollectionPolicy.create).toHaveBeenCalledWith({
        data: { organizationId: 'org-1', clientId: null, schedule: DEFAULT_SCHEDULE },
      });
      expect(view).toEqual(expect.objectContaining({ enabled: true, mode: 'APPROVE' }));
    });

    it('changes only the fields that were sent', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(policy());
      prisma.invoiceCollectionPolicy.update = jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ ...policy(), ...data }));

      await service.upsertPolicy('org-1', { paused: true });

      expect(prisma.invoiceCollectionPolicy.update).toHaveBeenCalledWith({ where: { id: 'pol-1' }, data: { paused: true } });
    });

    it('stores a new schedule as plain steps', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(policy());
      prisma.invoiceCollectionPolicy.update = jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ ...policy(), ...data }));

      await service.upsertPolicy('org-1', { schedule: [{ offsetDays: 0, template: 'due' }] });

      expect(prisma.invoiceCollectionPolicy.update).toHaveBeenCalledWith({
        where: { id: 'pol-1' },
        data: { schedule: [{ offsetDays: 0, template: 'due' }] },
      });
    });

    it('looks up the policy by the caller\'s organization only', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findFirst.mockResolvedValue(null);

      await service.getPolicy('org-7');

      expect(prisma.invoiceCollectionPolicy.findFirst).toHaveBeenCalledWith({ where: { organizationId: 'org-7', clientId: null } });
    });
  });

  describe('enrollEligibleInvoices', () => {
    const enrolledPolicy = { ...policy(), organization: { timezone: 'Africa/Lagos' } };

    it('enrols an invoice at the first step that has not passed', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findMany.mockResolvedValue([enrolledPolicy]);
      prisma.invoice.findMany.mockResolvedValue([{ id: 'inv-1', dueDate: new Date('2026-12-10T00:00:00Z') }]);

      const count = await service.enrollEligibleInvoices(NOW);

      expect(count).toBe(1);
      expect(prisma.invoiceCollection.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          invoiceId: 'inv-1',
          state: 'SCHEDULED',
          stepIndex: 1, // the -2 day step is already past
          nextActionAt: new Date('2026-12-10T08:00:00.000Z'),
        }),
      });
    });

    it('marks an invoice whose whole schedule has passed as needing the owner, without sending', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findMany.mockResolvedValue([enrolledPolicy]);
      prisma.invoice.findMany.mockResolvedValue([{ id: 'inv-9', dueDate: new Date('2026-11-27T00:00:00Z') }]);

      await service.enrollEligibleInvoices(NOW);

      expect(prisma.invoiceCollection.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ state: 'OWNER_ATTENTION', nextActionAt: null }),
      });
    });

    it('only looks at open invoices without a collection row, and skips old debt', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findMany.mockResolvedValue([enrolledPolicy]);

      await service.enrollEligibleInvoices(NOW);

      const { where } = prisma.invoice.findMany.mock.calls[0][0];
      expect(where.status).toEqual({ in: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'] });
      expect(where.collection).toEqual({ is: null });
      expect(where.client).toEqual({ phone: { not: null }, whatsappOptIn: true, whatsappOptedOutAt: null }); // only customers we can message
      expect(where.deletedAt).toBeNull();
      expect(where.dueDate.gte).toEqual(new Date('2026-11-26T10:00:00.000Z')); // 14 days back
    });

    it('ignores an invoice another run already enrolled', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollectionPolicy.findMany.mockResolvedValue([enrolledPolicy]);
      prisma.invoice.findMany.mockResolvedValue([{ id: 'inv-1', dueDate: new Date('2026-12-10T00:00:00Z') }]);
      prisma.invoiceCollection.create.mockRejectedValue(uniqueViolation());

      await expect(service.enrollEligibleInvoices(NOW)).resolves.toBe(0);
    });
  });

  describe('handleInboundMessage', () => {
    const msg = (text: string, over: Record<string, unknown> = {}) => ({
      providerMessageId: 'wamid.in-1',
      from: '2348031234567',
      type: 'text',
      text,
      contextId: 'wamid.out-1',
      ...over,
    });
    const outbound = { organizationId: 'org-1', invoiceId: 'inv-1', clientId: 'client-1' };

    function inbound(text: string, state = 'REMINDING', over: Record<string, unknown> = {}) {
      const ctx = setup();
      ctx.prisma.whatsappMessage.findUnique.mockResolvedValue(outbound);
      ctx.prisma.invoiceCollection.findUnique.mockResolvedValue(collection({ state }));
      return { ...ctx, run: () => ctx.service.handleInboundMessage(msg(text, over), NOW) };
    }

    it('a promise parks the invoice until that day and drops the queued reminder', async () => {
      const { prisma, run } = inbound('I will pay tomorrow');
      await run();
      expect(prisma.inboundWhatsappMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ invoiceId: 'inv-1', intent: 'WILL_PAY_ON', promisedDate: new Date('2026-12-11T00:00:00.000Z') }),
      });
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({ state: 'PROMISED', promisedDate: new Date('2026-12-11T00:00:00.000Z'), nextActionAt: null }),
      });
      expect(prisma.invoiceCollectionReminder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { invoiceId: 'inv-1', status: 'PENDING_APPROVAL' } }),
      );
    });

    it('"I have paid" asks the owner to check and never touches the invoice', async () => {
      const { prisma, run } = inbound('I have paid');
      await run();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith({
        where: { invoiceId: 'inv-1' },
        data: expect.objectContaining({ state: 'OWNER_ATTENTION', nextActionAt: null }),
      });
      expect(prisma.invoice.update).toBeUndefined();
    });

    it('anything unclear goes to the owner', async () => {
      const { prisma, run } = inbound('who is this?');
      await run();
      expect(prisma.invoiceCollection.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: 'OWNER_ATTENTION' }) }),
      );
    });

    it('STOP records the opt-out, drops queued reminders and stops chasing that customer', async () => {
      const { prisma, run } = inbound('STOP');
      await run();
      expect(prisma.client.updateMany).toHaveBeenCalledWith({
        where: { id: 'client-1', organizationId: 'org-1' },
        data: { whatsappOptIn: false, whatsappOptedOutAt: NOW },
      });
      expect(prisma.invoiceCollectionReminder.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ invoice: { clientId: 'client-1' } }) }),
      );
      expect(prisma.invoiceCollection.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: 'OWNER_ATTENTION' }) }),
      );
    });

    it('STOP with no client on the matched message still opts out whoever holds that number', async () => {
      const ctx = setup();
      ctx.prisma.whatsappMessage.findUnique.mockResolvedValue({ organizationId: 'org-1', invoiceId: null, clientId: null }); // e.g. a receipt sent before clientId was stored
      ctx.prisma.$queryRaw.mockResolvedValue([{ id: 'client-9', organization_id: 'org-1' }]);
      await ctx.service.handleInboundMessage(msg('STOP'), NOW);
      expect(ctx.prisma.client.updateMany).toHaveBeenCalledWith({
        where: { id: 'client-9', organizationId: 'org-1' },
        data: { whatsappOptIn: false, whatsappOptedOutAt: NOW },
      });
    });

    it('STOP that matches no message at all opts out the number across businesses', async () => {
      const ctx = setup();
      ctx.prisma.whatsappMessage.findUnique.mockResolvedValue(null);
      ctx.prisma.$queryRaw.mockResolvedValue([
        { id: 'client-1', organization_id: 'org-1' },
        { id: 'client-2', organization_id: 'org-2' },
      ]);
      await ctx.service.handleInboundMessage(msg('STOP'), NOW);
      expect(ctx.prisma.client.updateMany).toHaveBeenCalledTimes(2);
      expect(ctx.prisma.client.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'client-2', organizationId: 'org-2' } }));
    });

    it('a failure while acting rolls everything back, so the retry is not skipped as a duplicate', async () => {
      const { prisma, run } = inbound('I will pay tomorrow');
      prisma.invoiceCollection.update.mockRejectedValue(new Error('db blip'));
      let committed = false;
      prisma.$transaction = jest.fn(async (fn: (tx: any) => Promise<unknown>) => {
        const result = await fn(prisma); // throws -> never reaches the commit line
        committed = true;
        return result;
      });
      await expect(run()).rejects.toThrow('db blip');
      expect(committed).toBe(false);
    });

    it('is idempotent: a retried webhook message is not acted on twice', async () => {
      const { prisma, run } = inbound('I will pay tomorrow');
      prisma.inboundWhatsappMessage.create.mockRejectedValue(uniqueViolation());
      await run();
      expect(prisma.invoiceCollection.update).not.toHaveBeenCalled();
    });

    it('ignores replies about invoices that are already paid or closed', async () => {
      const { prisma, run } = inbound('I will pay tomorrow', 'PAID');
      await run();
      expect(prisma.invoiceCollection.update).not.toHaveBeenCalled();
    });

    it('records but does not act on a message that matches no reminder', async () => {
      const ctx = setup();
      ctx.prisma.whatsappMessage.findUnique.mockResolvedValue(null);
      await ctx.service.handleInboundMessage(msg('I will pay tomorrow'), NOW);
      expect(ctx.prisma.inboundWhatsappMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ organizationId: null, invoiceId: null, replyToProviderMessageId: 'wamid.out-1' }),
      });
      expect(ctx.prisma.invoiceCollection.update).not.toHaveBeenCalled();
    });

    it('without a reply context, falls back to the last reminder sent to that number', async () => {
      const ctx = setup();
      ctx.prisma.whatsappMessage.findFirst.mockResolvedValue(outbound);
      ctx.prisma.invoiceCollection.findUnique.mockResolvedValue(collection());
      await ctx.service.handleInboundMessage(msg('I will pay tomorrow', { contextId: null }), NOW);
      expect(ctx.prisma.whatsappMessage.findFirst).toHaveBeenCalledWith(
        // only a reminder from the last 72 hours; an old one is not "the conversation"
        expect.objectContaining({ where: { toPhone: '2348031234567', invoiceId: { not: null }, createdAt: { gte: new Date('2026-12-07T10:00:00Z') } } }),
      );
      expect(ctx.prisma.invoiceCollection.update).toHaveBeenCalled();
    });
  });

  describe('listNeedingAttention', () => {
    it.each([
      ['a reply', { lastReply: true }, 'replied'],
      ['the customer opted out', { client: { whatsappOptedOutAt: NOW } }, 'opted_out'],
      ['no phone number', { client: { phone: null } }, 'no_consent'],
      ['no WhatsApp consent', { client: { whatsappOptIn: false } }, 'no_consent'],
      ['reminders were sent and nobody replied', { messagesSent: 3 }, 'all_sent'],
      ['nothing was ever sent to a messageable customer', {}, 'none_sent'],
    ])('explains why: %s -> %s', async (_label, over: any, reason) => {
      const { service, prisma } = setup();
      prisma.invoiceCollection.findMany.mockResolvedValue([{
        invoiceId: 'inv-1', messagesSent: over.messagesSent ?? 0, lastActionAt: NOW,
        invoice: { invoiceNumber: 'INV-1', client: { name: 'Emeka', phone: '0803', whatsappOptIn: true, whatsappOptedOutAt: null, ...(over.client ?? {}) } },
      }]);
      prisma.inboundWhatsappMessage.findMany.mockResolvedValue(over.lastReply ? [{ invoiceId: 'inv-1', body: 'hi', intent: 'OTHER', createdAt: NOW }] : []);
      const [item] = await service.listNeedingAttention('org-1');
      expect(item.reason).toBe(reason);
      expect(item.invoice.client).toEqual({ name: 'Emeka' }); // contact details are not sent to the page
    });

    it('pairs each invoice with the customer\'s latest reply', async () => {
      const { service, prisma } = setup();
      prisma.invoiceCollection.findMany.mockResolvedValue([{ invoiceId: 'inv-1', messagesSent: 2, lastActionAt: NOW, invoice: { invoiceNumber: 'INV-0214' } }]);
      prisma.inboundWhatsappMessage.findMany.mockResolvedValue([
        { invoiceId: 'inv-1', body: 'I have paid', intent: 'CLAIMS_PAID', createdAt: NOW },
        { invoiceId: 'inv-1', body: 'older', intent: 'OTHER', createdAt: new Date('2026-12-01') },
      ]);
      const result = await service.listNeedingAttention('org-1');
      expect(result[0].lastReply?.body).toBe('I have paid');
      expect(prisma.invoiceCollection.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { organizationId: 'org-1', state: 'OWNER_ATTENTION' } }),
      );
    });
  });
});
