import { DiagnoseOrderClosingTool, summarizeOrderClosing } from './diagnose-order-closing';

const NOW = new Date('2026-12-27T18:00:00.000Z');
const connected = { moniepointBusinessId: 'b', moniepointWebhookSubscriptionId: 's', moniepointWebhookSecretEncrypted: 'secret-value' };

describe('DiagnoseOrderClosingTool', () => {
  let org: Record<string, unknown> | null;
  let counts: { total: number; moniepoint: number; paystack: number; waiting: number };
  const wheres: any[] = [];
  const prisma = {
    organization: { findUnique: jest.fn(async ({ where }: any) => { wheres.push({ organizationId: where.id }); return org; }) },
    order: {
      count: jest.fn(async ({ where }: any) => {
        wheres.push(where);
        if (where.status === 'CLOSED_UNPAID') return counts.waiting;
        const method = where.payments?.some.paymentMethod;
        if (!method) return counts.total;
        return method.equals === 'PAYSTACK' ? counts.paystack : counts.moniepoint;
      }),
      findFirst: jest.fn(async ({ where }: any) => { wheres.push(where); return counts.moniepoint ? { closedAt: NOW } : null; }),
    },
  };
  const tool = new DiagnoseOrderClosingTool(prisma as any);
  const run = () => tool.run({ organizationId: 'org-a' }, NOW);
  const codes = async () => (await run()).findings.map((f) => f.code);

  beforeEach(() => {
    wheres.length = 0;
    org = { ...connected };
    counts = { total: 0, moniepoint: 0, paystack: 0, waiting: 0 };
  });

  it('says Moniepoint closed them only when it did', async () => {
    counts = { total: 50, moniepoint: 42, paystack: 0, waiting: 0 };
    const r = await run();
    expect(r.findings.map((f) => f.code)).toEqual(['MONIEPOINT_CLOSED_ORDERS']);
    expect(r.findings[0].evidence).toMatchObject({ orders: 42, ofAllClosed: 50, days: 7 });
    expect(r.closedPaid).toEqual({ total: 50, byMoniepoint: 42, byPaystackLink: 0, byStaff: 8 });
  });

  it('says staff closed them when nothing was automatic, even if Moniepoint is connected', async () => {
    counts.total = 30;
    const r = await run();
    expect(r.moniepointConnected).toBe(true);
    expect(r.findings.map((f) => f.code)).toEqual(['STAFF_CLOSED_ORDERS']);
    expect(r.findings[0].evidence).toMatchObject({ orders: 30, moniepointConnected: true });
  });

  it('counts Moniepoint as connected only when payments can arrive', async () => {
    org = { ...connected, moniepointWebhookSecretEncrypted: null };
    expect((await run()).moniepointConnected).toBe(false);
    org = { moniepointBusinessId: null, moniepointWebhookSubscriptionId: null, moniepointWebhookSecretEncrypted: null };
    expect((await run()).moniepointConnected).toBe(false);
  });

  it('reports Paystack links and orders that only look closed', async () => {
    counts = { total: 10, moniepoint: 0, paystack: 2, waiting: 3 };
    expect(await codes()).toEqual(['PAYSTACK_CLOSED_ORDERS', 'WAITING_FOR_PAYMENT']);
  });

  it('finds nothing when no order closed', async () => {
    expect(await codes()).toEqual([]);
  });

  it('scopes every query to the business, looks back 7 days and leaves online orders out', async () => {
    counts.total = 1;
    await run();
    expect(wheres).toHaveLength(6);
    for (const w of wheres) expect(w.organizationId).toBe('org-a');
    for (const w of wheres.filter((x) => x.status === 'CLOSED_PAID')) {
      expect(w.closedAt.gte).toEqual(new Date('2026-12-20T18:00:00.000Z'));
      expect(w.onlineOrder).toEqual({ is: null });
    }
  });

  it('never returns the webhook secret, and a missing business is an error', async () => {
    const r = await run();
    expect(JSON.stringify([r, summarizeOrderClosing(r)])).not.toContain('secret-value');
    org = null;
    await expect(run()).rejects.toThrow('Organization not found');
  });
});
