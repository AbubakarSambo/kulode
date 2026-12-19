import { PrintingService } from './printing.service';

const ORG = 'org-1';

function build(job: { orderId: string | null; type: string; attempts: number; ageMs: number }) {
  const row = {
    id: 'job-1',
    orderId: job.orderId,
    attempts: job.attempts,
    printedAt: null,
    createdAt: new Date(Date.now() - job.ageMs),
    payload: { type: job.type },
    printer: { organization: { name: 'Org' } },
  };
  const prisma = {
    printJob: {
      findFirst: jest.fn(async () => row),
      update: jest.fn(async (_args: { where: unknown; data: Record<string, unknown> }) => row),
      findMany: jest.fn(async (_args: { where: { OR: Array<Record<string, unknown>> } }) => []),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
  };
  return { service: new PrintingService(prisma as never), prisma };
}

const sentData = (prisma: ReturnType<typeof build>['prisma']) => prisma.printJob.update.mock.calls[0][0].data;

describe('PrintingService.reportJobResult automatic retry', () => {
  it('puts a failed docket back in the queue and keeps the error', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 0, ageMs: 5_000 });

    await service.reportJobResult(ORG, 'job-1', 'FAILED', 'Printer connection timed out');

    expect(sentData(prisma)).toMatchObject({ status: 'PENDING', error: 'Printer connection timed out', attempts: { increment: 1 } });
  });

  it('retries a cancellation docket too', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'CANCELLED', attempts: 1, ageMs: 5_000 });

    await service.reportJobResult(ORG, 'job-1', 'FAILED', 'x');

    expect(sentData(prisma).status).toBe('PENDING');
  });

  it('gives up after the third failed try', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 2, ageMs: 5_000 });

    await service.reportJobResult(ORG, 'job-1', 'FAILED', 'Printer connection timed out');

    expect(sentData(prisma).status).toBe('FAILED');
  });

  it('does not retry once the docket is older than ten minutes', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 0, ageMs: 11 * 60 * 1000 });

    await service.reportJobResult(ORG, 'job-1', 'FAILED', 'x');

    expect(sentData(prisma).status).toBe('FAILED');
  });

  it.each([
    ['a test print', null, 'TEST'],
    ['a bill', 'o-1', 'BILL'],
  ])('does not retry %s', async (_name, orderId, type) => {
    const { service, prisma } = build({ orderId, type, attempts: 0, ageMs: 5_000 });

    await service.reportJobResult(ORG, 'job-1', 'FAILED', 'x');

    expect(sentData(prisma).status).toBe('FAILED');
  });

  it('marks a successful print as sent', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 1, ageMs: 5_000 });

    await service.reportJobResult(ORG, 'job-1', 'SENT');

    expect(sentData(prisma)).toMatchObject({ status: 'SENT', error: null });
  });
});

describe('PrintingService retry timing', () => {
  it('holds a retried job back until its pause is over, but not a fresh one', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 0, ageMs: 0 });

    await service.claimPendingJobs(ORG);

    const where = prisma.printJob.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ attempts: 0 }, { updatedAt: { lte: expect.any(Date) } }]);
    const cutoff = (where.OR[1].updatedAt as { lte: Date }).lte;
    expect(Date.now() - cutoff.getTime()).toBeGreaterThanOrEqual(14_000);
    expect(Date.now() - cutoff.getTime()).toBeLessThanOrEqual(16_000);
  });

  it('a reprint asked for by staff starts from zero attempts', async () => {
    const { service, prisma } = build({ orderId: 'o-1', type: 'NEW', attempts: 3, ageMs: 60_000 });

    await service.retryJob(ORG, 'job-1');

    expect(prisma.printJob.update).toHaveBeenCalledWith({
      where: { id: 'job-1' },
      data: { status: 'PENDING', error: null, attempts: 0 },
    });
  });
});
