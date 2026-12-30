import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { UserRole } from '@prisma/client';
import { PERMISSIONS } from '../../common/permissions';
import { SupportChatController } from './support-chat.controller';
import { SUPPORT_CHAT_DAILY_LIMIT, SupportChatService } from './support-chat.service';

const USER: any = { id: 'u1', organizationId: 'org-1', roles: ['ADMIN'] };
const RESULT = { turnId: 't1', conversationId: 'c1', topic: 'Printing', reply: 'Tick the category.', articles: ['a'], accountCheck: 'secret note', handoff: false, handoffReason: 'secret reason', urgent: true, confidence: 'high', toolsUsed: ['x'], safeToSend: true };

describe('SupportChatService', () => {
  const prisma = { organization: { findUnique: jest.fn() }, agentTurn: { count: jest.fn(), updateMany: jest.fn() } };
  const agent = { draft: jest.fn() };
  const handover = { alert: jest.fn(), schedule: jest.fn() };
  const analytics = { capture: jest.fn() };
  const service = new SupportChatService(prisma as any, agent as any, handover as any, analytics as any);
  const saved = { ...process.env };

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.SUPPORT_CHAT_ENABLED = 'true';
    process.env.SUPPORT_AGENT_ENABLED = 'true';
    prisma.organization.findUnique.mockResolvedValue({ supportChatEnabled: true });
    prisma.agentTurn.count.mockResolvedValue(0);
    prisma.agentTurn.updateMany.mockResolvedValue({ count: 1 });
    agent.draft.mockResolvedValue(RESULT);
    handover.alert.mockResolvedValue({ sent: true });
  });
  afterAll(() => { process.env = saved; });

  const closed = async (user = USER) => {
    expect(await service.status(user)).toEqual({ available: false });
    await expect(service.ask(user, { question: 'q' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.feedback(user, 't1', false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(agent.draft).not.toHaveBeenCalled();
    expect(handover.alert).not.toHaveBeenCalled();
  };

  it('is closed when either server switch is off', async () => {
    delete process.env.SUPPORT_CHAT_ENABLED;
    await closed();
    process.env.SUPPORT_CHAT_ENABLED = 'true';
    process.env.SUPPORT_AGENT_ENABLED = 'false';
    await closed();
  });

  it('is closed for a business that is not switched on', async () => {
    prisma.organization.findUnique.mockResolvedValue({ supportChatEnabled: false });
    await closed();
  });

  it('is closed to us viewing or setting up the business', async () => {
    await closed({ ...USER, impersonationSessionId: 's' });
    await closed({ ...USER, viaSetupAccess: true });
  });

  it('is for every role, on every route', () => {
    const everyone = Object.values(UserRole).sort();
    expect([...PERMISSIONS.SUPPORT_CHAT].sort()).toEqual(everyone);
    for (const route of ['status', 'ask', 'feedback'] as const) {
      const handler = SupportChatController.prototype[route];
      const roles = Reflect.getMetadataKeys(handler).map((k) => Reflect.getMetadata(k, handler)).find((v) => Array.isArray(v) && v.includes('ADMIN'));
      expect({ route, roles: [...(roles ?? [])].sort() }).toEqual({ route, roles: everyone });
    }
    expect(Reflect.getMetadata(GUARDS_METADATA, SupportChatController)).toBeUndefined(); // the app-wide guards apply
  });

  it('asks as the signed-in person and business, and returns none of our own notes', async () => {
    const r = await service.ask(USER, { question: 'q', conversationId: 'c1' });
    expect(agent.draft).toHaveBeenCalledWith({ organizationId: 'org-1', userId: 'u1', question: 'q', conversationId: 'c1', channel: 'in_app', askedByRoles: ['ADMIN'], source: 'real' });
    expect(r).toEqual({ turnId: 't1', conversationId: 'c1', reply: 'Tick the category.', handover: 'none' });
    expect(handover.alert).not.toHaveBeenCalled();
  });

  it('never shows a reply that is not safe to send, and passes it on', async () => {
    agent.draft.mockResolvedValue({ ...RESULT, reply: 'see https://bad.example', safeToSend: false, handoff: true });
    const r = await service.ask(USER, { question: 'q' });
    expect(r.reply).not.toContain('bad.example');
    expect(r.handover).toBe('passed_on');
    expect(handover.alert).toHaveBeenCalledWith('t1');
  });

  it('says it was passed on only when it was', async () => {
    agent.draft.mockResolvedValue({ ...RESULT, handoff: true });
    handover.alert.mockResolvedValue({ sent: false, reason: 'off' });
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('not_passed_on');
    handover.alert.mockResolvedValue({ sent: false, reason: 'failed' });
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('not_passed_on');
    handover.alert.mockRejectedValue(new Error('db down'));
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('not_passed_on');
    handover.alert.mockResolvedValue({ sent: false, reason: 'already_sent' });
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('passed_on');
    agent.draft.mockResolvedValue({ ...RESULT, turnId: null, handoff: true });
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('not_passed_on');
  });

  it('holds a hand-off that can wait, and does not say it was passed on yet', async () => {
    agent.draft.mockResolvedValue({ ...RESULT, handoff: true, urgent: false });
    handover.schedule.mockResolvedValue(true);
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('pending');
    expect(handover.schedule).toHaveBeenCalledWith('t1', 'org-1');
    expect(handover.alert).not.toHaveBeenCalled();
    handover.schedule.mockResolvedValue(false);
    expect((await service.ask(USER, { question: 'q' })).handover).toBe('not_passed_on');
  });

  it('stops at the daily limit, counted for this business and channel', async () => {
    prisma.agentTurn.count.mockResolvedValue(SUPPORT_CHAT_DAILY_LIMIT);
    await expect(service.ask(USER, { question: 'q' })).rejects.toMatchObject({ status: 429 });
    expect(prisma.agentTurn.count.mock.calls[0][0].where).toMatchObject({ organizationId: 'org-1', channel: 'in_app' });
    expect(agent.draft).not.toHaveBeenCalled();
    prisma.agentTurn.count.mockResolvedValue(SUPPORT_CHAT_DAILY_LIMIT - 1);
    await expect(service.ask(USER, { question: 'q' })).resolves.toBeDefined();
  });

  it('records feedback only on the person\'s own question, and "no" alerts the team', async () => {
    expect(await service.feedback(USER, 't1', true)).toEqual({ handover: 'none' });
    expect(handover.alert).not.toHaveBeenCalled();
    expect(await service.feedback(USER, 't1', false)).toEqual({ handover: 'passed_on' });
    for (const [arg] of prisma.agentTurn.updateMany.mock.calls) expect(arg.where).toMatchObject({ id: 't1', organizationId: 'org-1', userId: 'u1', channel: 'in_app' });
    prisma.agentTurn.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.feedback(USER, 'someone-elses', false)).rejects.toBeInstanceOf(NotFoundException);
    expect(handover.alert).toHaveBeenCalledTimes(1);
  });

  it('counts answers, feedback and the limit by role, without the question or the answer', async () => {
    const secret = 'my private question';
    await service.ask(USER, { question: secret, conversationId: 'c1' });
    expect(analytics.capture).toHaveBeenLastCalledWith('org-1', 'support_chat_answered', {
      roles: ['ADMIN'], needs_person: false, handover: 'none', reply_shown: true, confidence: 'high', tools_used: ['x'], follow_up: true, latency_ms: expect.any(Number),
    });
    await service.feedback(USER, 't1', false);
    expect(analytics.capture).toHaveBeenLastCalledWith('org-1', 'support_chat_feedback', { roles: ['ADMIN'], helped: false });
    prisma.agentTurn.count.mockResolvedValue(SUPPORT_CHAT_DAILY_LIMIT);
    await expect(service.ask(USER, { question: secret })).rejects.toMatchObject({ status: 429 });
    expect(analytics.capture).toHaveBeenLastCalledWith('org-1', 'support_chat_limit_reached', { roles: ['ADMIN'], limit: SUPPORT_CHAT_DAILY_LIMIT });
    expect(analytics.capture).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(analytics.capture.mock.calls)).not.toMatch(/private question|Tick the category|secret/);
  });
});
