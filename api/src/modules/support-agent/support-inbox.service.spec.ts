import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListSupportChatsDto } from './dto/list-support-chats.dto';
import { CHATS_PER_PAGE, SupportInboxService } from './support-inbox.service';

const turn = (over: any = {}) => ({
  id: 'abcd1234-0000', conversationId: 'c1', organizationId: 'org-1', userId: 'u1', createdAt: new Date(), questionRedacted: 'q', answerRedacted: 'a',
  withheld: false, handoff: false, handoffReason: null, handoverAlertedAt: null, helped: null, verdict: null,
  organization: { name: 'Test Kitchen' }, steps: [{ name: 'diagnose_item_printing', error: null, resultSummary: { findings: ['AGENT_OFFLINE'] } }], ...over,
});

describe('SupportInboxService', () => {
  const prisma = { agentTurn: { groupBy: jest.fn(), findMany: jest.fn() }, user: { findMany: jest.fn() } };
  const service = new SupportInboxService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.agentTurn.groupBy.mockResolvedValue([{ conversationId: 'c1' }]);
    prisma.agentTurn.findMany.mockResolvedValue([turn()]);
    prisma.user.findMany.mockResolvedValue([{ id: 'u1', firstName: 'Ada', lastName: 'Test', phone: null, roles: ['WAITER'] }]);
  });

  it('returns whole chats with who asked and what was checked in plain words', async () => {
    const r = await service.list({});
    expect(r.hasMore).toBe(false);
    expect(r.chats[0]).toMatchObject({ business: 'Test Kitchen', askedBy: { name: 'Ada Test', roles: ['WAITER'] }, turns: [{ reference: 'abcd1234', question: 'q', answer: 'a', checks: ['Printing: agent offline'] }] });
  });

  it('only ever reads in-app chats, whatever the filter', async () => {
    for (const filter of ['all', 'needs_person', 'not_helped', 'not_reviewed'] as const) await service.list({ filter, search: 'x' });
    for (const [a] of prisma.agentTurn.groupBy.mock.calls) expect(a.where.channel).toBe('in_app');
    for (const [a] of prisma.agentTurn.findMany.mock.calls) expect(a.where.channel).toBe('in_app');
  });

  it('keeps the order of the newest chats and says when there are more', async () => {
    const ids = Array.from({ length: CHATS_PER_PAGE + 1 }, (_, i) => `c${i}`);
    prisma.agentTurn.groupBy.mockResolvedValue(ids.map((conversationId) => ({ conversationId })));
    prisma.agentTurn.findMany.mockResolvedValue(ids.slice(0, -1).reverse().map((conversationId) => turn({ conversationId })));
    const r = await service.list({ page: 2 });
    expect(r.hasMore).toBe(true);
    expect(r.chats.map((c) => c.conversationId)).toEqual(ids.slice(0, -1));
    expect(prisma.agentTurn.groupBy.mock.calls[0][0]).toMatchObject({ skip: CHATS_PER_PAGE, take: CHATS_PER_PAGE + 1 });
  });

  it('rejects a bad page or filter', () => {
    const errors = (q: object) => validateSync(plainToInstance(ListSupportChatsDto, q)).length;
    expect(errors({ page: '2', filter: 'not_helped', search: 'kitchen' })).toBe(0);
    expect(errors({ page: '0' })).toBe(1);
    expect(errors({ filter: 'everything' })).toBe(1);
  });
});
