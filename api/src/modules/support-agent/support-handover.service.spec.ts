import { NotFoundException } from '@nestjs/common';
import { describeCheck, SupportHandoverService } from './support-handover.service';

const TURN = {
  id: '0f0e0d0c-1111-4222-8333-444455556666',
  organizationId: 'org-a',
  channel: 'in_app',
  userId: 'user-1',
  conversationId: null,
  createdAt: new Date('2026-12-27T18:00:00Z'),
  questionRedacted: 'A transfer closed table 4\nbut it was for table 6',
  handoff: true,
  handoffReason: 'A payment closed the wrong order',
  organization: { name: 'Mama Put' },
  steps: [{ name: 'diagnose_order_closing', error: null, resultSummary: { moniepointConnected: true, total: 90, byMoniepoint: 38, byPaystackLink: 0, byStaff: 52, waitingForPayment: 2, findings: ['MONIEPOINT_CLOSED_ORDERS'] } }],
};

describe('SupportHandoverService', () => {
  let turn: any;
  let alertedAt: Date | null;
  const prisma = {
    agentTurn: {
      findUnique: jest.fn(async () => turn),
      findFirst: jest.fn(),
      updateMany: jest.fn(async ({ where, data }: any) => {
        if ('handoverAlertedAt' in where && alertedAt !== where.handoverAlertedAt) return { count: 0 };
        alertedAt = data.handoverAlertedAt;
        return { count: 1 };
      }),
    },
    user: { findFirst: jest.fn() },
  };
  const whatsapp = { sendCustomerTemplate: jest.fn() };
  const service = new SupportHandoverService(prisma as any, whatsapp as any);
  const saved = { ...process.env };

  beforeEach(() => {
    jest.clearAllMocks();
    turn = { ...TURN };
    alertedAt = null;
    process.env.SUPPORT_HANDOVER_ENABLED = 'true';
    process.env.SUPPORT_HANDOVER_PHONES = '08030000001';
    prisma.user.findFirst.mockResolvedValue({ firstName: 'Ada', lastName: 'Obi', roles: ['SUPER_ADMIN'], phone: '08030000009' });
    whatsapp.sendCustomerTemplate.mockResolvedValue({ providerMessageId: 'm' });
  });
  afterAll(() => { process.env = saved; });

  it('does nothing at all unless it is switched on', async () => {
    for (const value of [undefined, 'false', '1']) {
      if (value === undefined) delete process.env.SUPPORT_HANDOVER_ENABLED;
      else process.env.SUPPORT_HANDOVER_ENABLED = value;
      expect(await service.alert(TURN.id)).toEqual({ sent: false, reason: 'off' });
    }
    expect(prisma.agentTurn.findUnique).not.toHaveBeenCalled();
    expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
  });

  it('says so when no number is set', async () => {
    process.env.SUPPORT_HANDOVER_PHONES = ' , ';
    expect(await service.alert(TURN.id)).toEqual({ sent: false, reason: 'no_number' });
  });

  it('sends the business, who asked, the question, what was checked and why', async () => {
    expect(await service.alert(TURN.id)).toEqual({ sent: true });
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledWith({
      organizationId: 'org-a',
      toPhone: '08030000001',
      templateName: 'support_handover_v1',
      bodyValues: [
        'Mama Put',
        'Ada Obi, super admin, 08030000009',
        'A transfer closed table 4 but it was for table 6',
        'Moniepoint closed 38 of 90 orders in the last 7 days, staff closed 52, 2 orders waiting for payment',
        'A payment closed the wrong order',
        '0f0e0d0c',
      ],
    });
    expect(prisma.user.findFirst.mock.calls[0][0].where).toEqual({ id: 'user-1', organizationId: 'org-a' });
  });

  it('marks a practice chat alert as practice', async () => {
    turn.channel = 'draft';
    await service.alert(TURN.id);
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues[1]).toBe('TariOne practice chat');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('never sends an empty value, and stays inside the 1,024 character limit', async () => {
    turn = { ...TURN, userId: null, organization: null, questionRedacted: '', handoffReason: null, steps: [] };
    await service.alert(TURN.id);
    for (const v of whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues) expect(v).not.toBe('');

    alertedAt = null;
    const long = 'x'.repeat(3000);
    prisma.user.findFirst.mockResolvedValue({ firstName: long, lastName: long, roles: ['CASHIER'], phone: null });
    turn = { ...TURN, organization: { name: long }, questionRedacted: long, handoffReason: long, steps: [{ name: long, error: null, resultSummary: null }] };
    await service.alert(TURN.id);
    const values: string[] = whatsapp.sendCustomerTemplate.mock.calls[1][0].bodyValues;
    expect(values.join('').length).toBeLessThanOrEqual(750); // the template's own wording is under 270
  });

  it('adds how the chat started to a follow-up, still inside the limit', async () => {
    turn = { ...TURN, conversationId: 'c1', questionRedacted: 'yes the second one' };
    prisma.agentTurn.findFirst.mockResolvedValue({ questionRedacted: 'My transfer did not arrive' });
    await service.alert(TURN.id);
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues[2]).toBe('yes the second one (first asked: My transfer did not arrive)');
    expect(prisma.agentTurn.findFirst.mock.calls[0][0].where).toMatchObject({ conversationId: 'c1', organizationId: 'org-a' });

    alertedAt = null;
    turn.questionRedacted = 'x'.repeat(900);
    prisma.agentTurn.findFirst.mockResolvedValue({ questionRedacted: 'y'.repeat(900) });
    await service.alert(TURN.id);
    expect(whatsapp.sendCustomerTemplate.mock.calls[1][0].bodyValues[2].length).toBeLessThanOrEqual(290);
  });

  it('says when a check failed', async () => {
    turn.steps = [{ name: 'get_account_context', error: 'boom', resultSummary: null }, { name: 'diagnose_item_printing', error: null, resultSummary: { findings: [] } }];
    await service.alert(TURN.id);
    expect(whatsapp.sendCustomerTemplate.mock.calls[0][0].bodyValues[3]).toBe('Plan: the check failed. Printing: nothing wrong found');
  });

  it('sends once, even when asked twice at the same moment', async () => {
    const results = await Promise.all([service.alert(TURN.id), service.alert(TURN.id)]);
    expect(results).toContainEqual({ sent: true });
    expect(results).toContainEqual({ sent: false, reason: 'already_sent' });
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
  });

  it('reaches the other numbers when one fails', async () => {
    process.env.SUPPORT_HANDOVER_PHONES = '08030000001, 08030000002, 08030000001';
    whatsapp.sendCustomerTemplate.mockRejectedValueOnce(new Error('bad number'));
    expect(await service.alert(TURN.id)).toEqual({ sent: true });
    expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(2);
  });

  it('admits it when nobody was reached, and can be tried again', async () => {
    whatsapp.sendCustomerTemplate.mockRejectedValueOnce(new Error('template not approved'));
    expect(await service.alert(TURN.id)).toEqual({ sent: false, reason: 'failed' });
    expect(await service.alert(TURN.id)).toEqual({ sent: true });
  });

  it('refuses a question that does not need a person, and an unknown one', async () => {
    turn.handoff = false;
    expect(await service.alert(TURN.id)).toEqual({ sent: false, reason: 'not_a_handoff' });
    turn = null;
    await expect(service.alert(TURN.id)).rejects.toBeInstanceOf(NotFoundException);
    expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
  });

  describe('held alerts', () => {
    const NOW = new Date('2026-12-30T12:00:00Z');
    const DUE = { id: TURN.id, organizationId: 'org-a', conversationId: 'c1', createdAt: new Date('2026-12-30T11:50:00Z'), helped: null };
    const run = async (later: unknown, due: object = DUE) => {
      (prisma.agentTurn as any).findMany = jest.fn().mockResolvedValue([due]);
      prisma.agentTurn.findFirst.mockResolvedValueOnce(later);
      await service.sendDue(NOW);
    };

    it('sends when nothing was said after it', async () => {
      await run(null);
      expect(whatsapp.sendCustomerTemplate).toHaveBeenCalledTimes(1);
    });

    it('drops it once a later answer is in, or the customer said it helped', async () => {
      await run({ createdAt: new Date('2026-12-30T11:51:00Z'), latencyMs: 900 });
      await run(null, { ...DUE, helped: true });
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
    });

    it('waits while the next answer is still being written', async () => {
      await run({ createdAt: new Date('2026-12-30T11:59:30Z'), latencyMs: null });
      expect(whatsapp.sendCustomerTemplate).not.toHaveBeenCalled();
      expect(prisma.agentTurn.updateMany).not.toHaveBeenCalled();
    });

    it('is not promised when nobody could be told', async () => {
      delete process.env.SUPPORT_HANDOVER_ENABLED;
      expect(await service.schedule(TURN.id, 'org-a', NOW)).toBe(false);
    });
  });
});

describe('describeCheck', () => {
  it.each([
    ['get_account_context', { plan: 'PRO', status: 'EXPIRED', readOnly: true }, 'Plan: pro, expired, read-only'],
    ['diagnose_item_printing', { findings: ['AGENT_OFFLINE'] }, 'Printing: agent offline'],
    ['diagnose_order_closing', { total: 1, byMoniepoint: 0, byPaystackLink: 0, byStaff: 1, waitingForPayment: 0, moniepointConnected: false }, 'staff closed 1, Moniepoint is not connected'],
    ['diagnose_order_closing', { total: 0, byMoniepoint: 0, byPaystackLink: 0, byStaff: 0, waitingForPayment: 0, moniepointConnected: true }, 'No orders closed in the last 7 days'],
  ])('%s', (name, summary, expected) => expect(describeCheck(name, null, summary)).toBe(expected));
});
