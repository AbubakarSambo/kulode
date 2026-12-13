import { PrintingService } from './printing.service';

const ORG = 'org-1';

function job(id: string) {
  return {
    id,
    payload: { escposText: `text-${id}` },
    printer: { id: 'p-1', name: 'BAR', station: 'Bar', connectionType: 'NETWORK', ipAddress: '10.0.0.5', port: 9100, devicePath: null },
  };
}

function build(pendingJobs: ReturnType<typeof job>[]) {
  // A tiny stand-in for the print_jobs table, so two polls can race over the same rows.
  const status = new Map(pendingJobs.map((j) => [j.id, 'PENDING']));
  const prisma = {
    printJob: {
      findMany: jest.fn(async () => pendingJobs.filter((j) => status.get(j.id) === 'PENDING')),
      updateMany: jest.fn(async ({ where, data }: { where: { id?: string; status?: string }; data: { status: string } }) => {
        if (!where.id) return { count: 0 }; // the stale-job sweep
        if (where.status && status.get(where.id) !== where.status) return { count: 0 };
        status.set(where.id, data.status);
        return { count: 1 };
      }),
    },
  };
  return { service: new PrintingService(prisma as never), prisma, status };
}

describe('PrintingService.claimPendingJobs', () => {
  it('hands out pending jobs and marks them dispatched', async () => {
    const { service, status } = build([job('a'), job('b')]);

    const jobs = await service.claimPendingJobs(ORG);

    expect(jobs.map((j) => j.id)).toEqual(['a', 'b']);
    expect(jobs[0]).toMatchObject({ escposText: 'text-a', printer: { name: 'BAR', ipAddress: '10.0.0.5' } });
    expect(status.get('a')).toBe('DISPATCHED');
  });

  it('gives each job to only one of two agents polling at the same moment', async () => {
    const { service } = build([job('a'), job('b'), job('c')]);

    // Both polls read the same three PENDING jobs before either claims them.
    const [first, second] = await Promise.all([service.claimPendingJobs(ORG), service.claimPendingJobs(ORG)]);

    const ids = [...first, ...second].map((j) => j.id).sort();
    expect(ids).toEqual(['a', 'b', 'c']);
  });

  it('only claims a job that is still pending', async () => {
    const { service, prisma } = build([job('a')]);

    await service.claimPendingJobs(ORG);

    const claimCall = prisma.printJob.updateMany.mock.calls.find(([arg]) => arg.where.id === 'a');
    expect(claimCall?.[0]).toEqual({ where: { id: 'a', status: 'PENDING' }, data: { status: 'DISPATCHED' } });
  });
});
