import { GetAccountContextTool, summarizeAccountContext } from './get-account-context';
import { effectivePlanFor } from '../../../common/plan-limits';

const NOW = new Date('2026-12-20T12:00:00Z');
const base = {
  planTier: 'PRO',
  subscriptionStatus: 'ACTIVE',
  billingPeriod: 'MONTHLY',
  trialEndDate: null as Date | null,
  subscriptionEndDate: null as Date | null,
  isGrandfathered: false,
  posMode: 'RESTAURANT',
  enabledModules: 'POS',
  paystackSubaccountCode: null as string | null,
  onlineOrderingSettings: null as { enabled: boolean } | null,
};

describe('GetAccountContextTool', () => {
  const findUnique = jest.fn();
  const tool = new GetAccountContextTool({ organization: { findUnique } } as any);
  const run = async (org: Partial<typeof base>) => {
    findUnique.mockResolvedValue({ ...base, ...org });
    return tool.run({ organizationId: 'org-1' }, NOW);
  };
  beforeEach(() => findUnique.mockReset());

  it('only ever reads the organization from the session, and selects no personal data', async () => {
    await run({});
    const arg = findUnique.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'org-1' });
    expect(Object.keys(arg.select).sort()).toEqual(
      ['billingPeriod', 'enabledModules', 'isGrandfathered', 'onlineOrderingSettings', 'paystackSubaccountCode', 'planTier', 'posMode', 'subscriptionEndDate', 'subscriptionStatus', 'trialEndDate'],
    );
    expect(arg.select.onlineOrderingSettings).toEqual({ select: { enabled: true } });
  });

  it('reports an active Pro business with nothing restricted and no findings', async () => {
    const r = await run({});
    expect(r.plan).toMatchObject({ stored: 'PRO', effective: 'PRO', status: 'ACTIVE', readOnly: false });
    expect(r.restrictedPages).toEqual([]);
    expect(r.maxUsers).toBeNull(); // no limit
    expect(r.mode).toBe('RESTAURANT');
    expect(r.findings).toEqual([]);
  });

  it('says inventory is restricted on Starter', async () => {
    const r = await run({ planTier: 'STARTER' });
    expect(r.plan.effective).toBe('STARTER');
    expect(r.restrictedPages).toContain('inventory');
  });

  it('treats an ended trial as Free and read-only', async () => {
    const r = await run({ subscriptionStatus: 'TRIALING', trialEndDate: new Date('2026-12-01T00:00:00Z') });
    expect(r.plan).toMatchObject({ stored: 'PRO', effective: 'FREE', readOnly: true });
    expect(r.restrictedPages).toContain('inventory');
    expect(r.findings.map((f) => f.code)).toEqual(['TRIAL_ENDED']);
  });

  it('reports a live trial with days left, unlimited users, and not read-only', async () => {
    const r = await run({ subscriptionStatus: 'TRIALING', trialEndDate: new Date('2026-12-25T12:00:00Z') });
    expect(r.plan).toMatchObject({ effective: 'PRO', readOnly: false });
    expect(r.maxUsers).toBeNull();
    expect(r.findings).toEqual([expect.objectContaining({ code: 'ON_TRIAL', evidence: { daysLeft: 5, trialEndsOn: '2026-12-25' } })]);
  });

  it('flags an expired subscription as read-only on Free', async () => {
    const r = await run({ subscriptionStatus: 'EXPIRED' });
    expect(r.plan).toMatchObject({ effective: 'FREE', readOnly: true });
    expect(r.findings.map((f) => f.code)).toEqual(['SUBSCRIPTION_EXPIRED']);
  });

  it('keeps a cancelled plan until its end date, then drops to Free', async () => {
    const still = await run({ subscriptionStatus: 'CANCELLED', subscriptionEndDate: new Date('2027-01-05T00:00:00Z') });
    expect(still.plan.effective).toBe('PRO');
    expect(still.findings).toEqual([]);
    const ended = await run({ subscriptionStatus: 'CANCELLED', subscriptionEndDate: new Date('2026-12-10T00:00:00Z') });
    expect(ended.plan.effective).toBe('FREE');
    expect(ended.findings.map((f) => f.code)).toEqual(['CANCELLED_AND_ENDED']);
  });

  it('notes a past-due payment without changing the plan', async () => {
    const r = await run({ subscriptionStatus: 'PAST_DUE' });
    expect(r.plan).toMatchObject({ effective: 'PRO', readOnly: false });
    expect(r.findings.map((f) => f.code)).toEqual(['PAYMENT_PAST_DUE']);
  });

  it('never makes a grandfathered business read-only or restricted', async () => {
    const r = await run({ planTier: 'FREE', subscriptionStatus: 'EXPIRED', isGrandfathered: true });
    expect(r.plan).toMatchObject({ grandfathered: true, readOnly: false });
    expect(r.restrictedPages).toEqual([]);
  });

  it('reports retail mode', async () => {
    expect((await run({ posMode: 'RETAIL' })).mode).toBe('RETAIL');
  });

  it('says whether a restaurant has Paystack and online ordering, without giving the Paystack code', async () => {
    expect((await run({})).onlineOrdering).toEqual({ enabled: false, paystackSetUp: false });
    const ready = await run({ paystackSubaccountCode: 'ACCT_test', onlineOrderingSettings: { enabled: true } });
    expect(ready.onlineOrdering).toEqual({ enabled: true, paystackSetUp: true });
    expect(JSON.stringify(ready)).not.toContain('ACCT_test');
    expect((await run({ paystackSubaccountCode: 'ACCT_test', onlineOrderingSettings: { enabled: false } })).onlineOrdering).toEqual({ enabled: false, paystackSetUp: true });
  });

  it('gives a retail shop no online ordering status, since it cannot use it', async () => {
    expect((await run({ posMode: 'RETAIL', paystackSubaccountCode: 'ACCT_test' })).onlineOrdering).toBeNull();
  });

  it('throws for an unknown business', async () => {
    findUnique.mockResolvedValue(null);
    await expect(tool.run({ organizationId: 'nope' }, NOW)).rejects.toThrow('Organization not found');
  });

  it('keeps only plan facts and finding codes in the trace', async () => {
    const r = await run({ subscriptionStatus: 'EXPIRED' });
    expect(summarizeAccountContext(r)).toEqual({
      summary: { plan: 'FREE', status: 'EXPIRED', readOnly: true, mode: 'RESTAURANT', onlineOrdering: { enabled: false, paystackSetUp: false }, restrictedPages: 10, findings: ['SUBSCRIPTION_EXPIRED'] },
      rowCount: 1,
    });
  });
});

describe('effectivePlanFor', () => {
  const org = { planTier: 'BUSINESS' as const, subscriptionStatus: 'ACTIVE', trialEndDate: null, subscriptionEndDate: null };
  it('matches PlanGuard: trial ended, expired and cancelled-and-ended are Free; the rest keep their plan', () => {
    expect(effectivePlanFor(org, NOW)).toBe('BUSINESS');
    expect(effectivePlanFor({ ...org, subscriptionStatus: 'TRIALING', trialEndDate: new Date('2026-12-19T00:00:00Z') }, NOW)).toBe('FREE');
    expect(effectivePlanFor({ ...org, subscriptionStatus: 'TRIALING', trialEndDate: new Date('2026-12-21T00:00:00Z') }, NOW)).toBe('BUSINESS');
    expect(effectivePlanFor({ ...org, subscriptionStatus: 'EXPIRED' }, NOW)).toBe('FREE');
    expect(effectivePlanFor({ ...org, subscriptionStatus: 'CANCELLED', subscriptionEndDate: null }, NOW)).toBe('BUSINESS');
    expect(effectivePlanFor({ ...org, subscriptionStatus: 'PAST_DUE' }, NOW)).toBe('BUSINESS');
  });
});
