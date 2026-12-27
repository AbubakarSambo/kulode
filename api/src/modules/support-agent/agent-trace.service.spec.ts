import { AgentTraceService } from './agent-trace.service';

describe('AgentTraceService', () => {
  const prisma = {
    agentTurn: { create: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() },
    agentStep: { create: jest.fn() },
  };
  const service = new AgentTraceService(prisma as any);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.agentTurn.create.mockResolvedValue({ id: 'turn-1' });
  });

  it('stores the question redacted, under the organization', async () => {
    const handle = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'call me on 08031234567 about ₦5,000' });
    expect(handle).toEqual({ turnId: 'turn-1', organizationId: 'org-1', steps: 0 });
    expect(prisma.agentTurn.create.mock.calls[0][0].data).toMatchObject({
      organizationId: 'org-1',
      channel: 'draft',
      source: 'real',
      questionRedacted: 'call me on [phone] about [amount]',
    });
  });

  it('records a tool step with its summary, a sequence number and redacted arguments', async () => {
    const id = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'q' });
    const result = await service.traceStep(
      id, 'tool', 'diagnose_item_printing', { item: 'jollof for 08031234567' },
      async () => ({ rows: 3 }),
      (r) => ({ summary: { rows: r.rows }, rowCount: r.rows }),
    );
    expect(result).toEqual({ rows: 3 });
    await service.traceStep(id, 'kb', 'read_kb', {}, async () => 1, () => ({ summary: {} }));

    const [first, second] = prisma.agentStep.create.mock.calls.map((c) => c[0].data);
    expect(first).toMatchObject({ turnId: 'turn-1', organizationId: 'org-1', seq: 1, kind: 'tool', name: 'diagnose_item_printing', rowCount: 3, resultSummary: { rows: 3 } });
    expect(first.argsRedacted).toEqual({ item: 'jollof for [phone]' });
    expect(first.durationMs).toBeGreaterThanOrEqual(0);
    expect(second.seq).toBe(2);
  });

  it('numbers steps per turn, so two turns never share a counter', async () => {
    prisma.agentTurn.create.mockResolvedValueOnce({ id: 'turn-a' }).mockResolvedValueOnce({ id: 'turn-b' });
    const a = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'q' });
    const b = await service.startTurn({ organizationId: 'org-2', channel: 'draft', question: 'q' });
    const step = (h: typeof a) => service.traceStep(h, 'tool', 't', {}, async () => 1, () => ({ summary: {} }));
    await step(a); await step(a); await step(b);
    const rows = prisma.agentStep.create.mock.calls.map((c) => c[0].data);
    expect(rows.map((r) => [r.turnId, r.organizationId, r.seq])).toEqual([['turn-a', 'org-1', 1], ['turn-a', 'org-1', 2], ['turn-b', 'org-2', 1]]);
  });

  it('records a failing step and rethrows the error', async () => {
    const id = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'q' });
    await expect(
      service.traceStep(id, 'tool', 'broken', {}, async () => { throw new Error('boom'); }, () => ({ summary: {} })),
    ).rejects.toThrow('boom');
    expect(prisma.agentStep.create.mock.calls[0][0].data).toMatchObject({ error: 'boom', seq: 1 });
  });

  it('never breaks the answer when tracing fails', async () => {
    prisma.agentTurn.create.mockRejectedValue(new Error('db down'));
    const id = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'q' });
    expect(id).toBeNull();
    const result = await service.traceStep(id, 'tool', 't', {}, async () => 'ok', () => ({ summary: {} }));
    expect(result).toBe('ok');
    expect(prisma.agentStep.create).not.toHaveBeenCalled();

    prisma.agentTurn.create.mockResolvedValue({ id: 'turn-2' });
    prisma.agentStep.create.mockRejectedValue(new Error('db down'));
    const id2 = await service.startTurn({ organizationId: 'org-1', channel: 'draft', question: 'q' });
    await expect(service.traceStep(id2, 'tool', 't', {}, async () => 'ok', () => ({ summary: {} }))).resolves.toBe('ok');
  });

  it('finishes a turn only for its own organization, with the answer redacted', async () => {
    await service.finishTurn({ turnId: 'turn-1', organizationId: 'org-1', steps: 0 }, { answer: 'ring 08031234567', handoff: true, handoffReason: 'money', tokensIn: 10 });
    const arg = prisma.agentTurn.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'turn-1', organizationId: 'org-1' });
    expect(arg.data).toMatchObject({ answerRedacted: 'ring [phone]', handoff: true, handoffReason: 'money', tokensIn: 10 });
  });

  it('records the verdict and the sent text (redacted) only for the turn\'s own organization', async () => {
    prisma.agentTurn.findUnique.mockResolvedValue({ organizationId: 'org-1' });
    await service.recordOutcome('turn-1', { verdict: 'edited', finalAnswerSent: 'ring 08031234567' });
    expect(prisma.agentTurn.updateMany).toHaveBeenCalledWith({
      where: { id: 'turn-1', organizationId: 'org-1' },
      data: { verdict: 'edited', finalAnswerRedacted: 'ring [phone]' },
    });
  });

  it('rejects an outcome for an unknown turn', async () => {
    prisma.agentTurn.findUnique.mockResolvedValue(null);
    await expect(service.recordOutcome('nope', { verdict: 'right' })).rejects.toThrow('Turn not found');
    expect(prisma.agentTurn.updateMany).not.toHaveBeenCalled();
  });

  it('does not repeat a withheld reply as something the customer was told', async () => {
    (prisma.agentTurn as any).findMany = jest.fn().mockResolvedValue([
      { questionRedacted: 'second', answerRedacted: 'bad', finalAnswerRedacted: null, withheld: true },
      { questionRedacted: 'first', answerRedacted: 'good', finalAnswerRedacted: null, withheld: false },
    ]);
    expect(await service.history({ conversationId: 'c', organizationId: 'org-1', userId: 'u', channel: 'in_app' })).toEqual([
      { question: 'first', reply: 'good' },
      { question: 'second', reply: null },
    ]);
  });
});
