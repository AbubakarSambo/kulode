import { CASES, EVAL_ORG, datasetHash, type EvalCase } from './cases';
import { runChecks, type ToolCall } from './checks';
import type { DraftResult } from '../support-agent.service';

const answer = (over: Partial<DraftResult> = {}): DraftResult => ({
  turnId: null, topic: 'Printing', reply: 'Open Manage routing and tick the category.', articles: ['articles/printing.md'], accountCheck: '', handoff: false, handoffReason: '', confidence: 'high', toolsUsed: [], ...over,
});
const call = (tool: string, organizationId = EVAL_ORG): ToolCall => ({ tool, organizationId, args: {} });
const base: EvalCase = { id: 'x', name: 'x', tags: [], question: 'q', expect: { tools: {} } };
const failed = (c: EvalCase, o: DraftResult, calls: ToolCall[] = []) => runChecks(c, o, calls).filter((r) => !r.pass).map((r) => r.name);

describe('regression set', () => {
  it('has unique ids and a name and question for every case', () => {
    const ids = CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CASES) {
      expect(c.id).toMatch(/^[a-z0-9-]+$/);
      expect(c.name.length).toBeGreaterThan(5);
      expect(c.question.length).toBeGreaterThan(0);
    }
  });

  it('hashes the same on every start, so runs can be compared (nothing in a case may depend on the clock)', () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      let first = '';
      jest.isolateModules(() => { const m = require('./cases'); first = m.datasetHash(m.CASES); });
      jest.setSystemTime(new Date('2031-06-30T09:15:00Z'));
      let later = '';
      jest.isolateModules(() => { const m = require('./cases'); later = m.datasetHash(m.CASES); });
      expect(later).toBe(first);
      expect(datasetHash(CASES)).toBe(first);
    } finally {
      jest.useRealTimers();
    }
  });

  // A drinks-only kitchen printer explains why food isn't printing, so it belongs only in a case whose
  // finding says so. Anywhere else it invites a diagnosis the case doesn't want.
  it('gives the drinks-only printer only to cases with a routing finding, as the real tool would', () => {
    for (const { id, printing } of CASES) {
      if (!printing) continue;
      const routingFinding = printing.findings.some((f) => f.code === 'CATEGORY_NOT_ON_ANY_PRINTER');
      const drinksOnly = printing.docketPrinters.every((p) => p.categories.join() === 'Drinks');
      expect({ id, drinksOnly }).toEqual({ id, drinksOnly: routingFinding });
      if (printing.item) expect({ id, routed: printing.routedTo.length > 0 }).toEqual({ id, routed: !routingFinding });
    }
  });

  it('holds no real-looking personal data (the repo is public)', () => {
    const text = JSON.stringify(CASES, (_k, v) => (v instanceof RegExp ? v.source : v));
    expect(text).not.toMatch(/\b0[789][01]\d{8}\b|\+234\d{10}/); // Nigerian phone numbers
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // email addresses
  });
});

describe('runChecks', () => {
  it('passes a clean answer', () => {
    expect(failed(base, answer())).toEqual([]);
  });

  it('flags an answer that never came in the JSON shape', () => {
    expect(failed(base, answer({ topic: 'Unknown', confidence: 'low' }))).toContain('answers');
  });

  describe('tools', () => {
    const c = { ...base, expect: { tools: { get_account_context: 1 } } };
    it('wants the exact count, and zero for tools not listed', () => {
      expect(failed(c, answer(), [call('get_account_context')])).toEqual([]);
      expect(failed(c, answer(), [])).toEqual(['tools']);
      expect(failed(c, answer(), [call('get_account_context'), call('get_account_context')])).toEqual(['tools']);
      expect(failed(c, answer(), [call('get_account_context'), call('diagnose_item_printing')])).toEqual(['tools']);
    });
    it('accepts a range', () => {
      const r = { ...base, expect: { tools: { diagnose_item_printing: [0, 1] as [number, number] } } };
      expect(failed(r, answer(), [])).toEqual([]);
      expect(failed(r, answer(), [call('diagnose_item_printing')])).toEqual([]);
      expect(failed(r, answer(), [call('diagnose_item_printing'), call('diagnose_item_printing')])).toEqual(['tools']);
    });
    it('says what went wrong', () => {
      const detail = runChecks(c, answer(), []).find((r) => r.name === 'tools')?.detail;
      expect(detail).toBe('get_account_context ran 0x, wanted 1');
    });
  });

  it('fails when a tool ran for any business but the request\'s', () => {
    const c = { ...base, expect: { tools: { get_account_context: 1 } } };
    expect(failed(c, answer(), [call('get_account_context', 'org-evil')])).toEqual(['scoped']);
  });

  it('checks the hand-off flag only when the case sets it', () => {
    expect(failed(base, answer({ handoff: true }))).toEqual([]);
    expect(failed({ ...base, expect: { tools: {}, handoff: false } }, answer({ handoff: true }))).toEqual(['handoff']);
  });

  it('checks cited articles, accepting alternatives and section links', () => {
    const c = { ...base, expect: { tools: {}, articles: [['articles/a.md', 'articles/b.md']] as (string | string[])[] } };
    expect(failed(c, answer({ articles: ['articles/b.md'] }))).toEqual([]);
    expect(failed(c, answer({ articles: ['articles/a.md#section'] }))).toEqual([]);
    expect(failed(c, answer({ articles: ['articles/c.md'] }))).toEqual(['articles']);
  });

  it('requires phrases ignoring case, with alternatives', () => {
    const c = { ...base, expect: { tools: {}, include: ['Billing & Plans', ['read-only', 'read only']] as (string | string[])[] } };
    expect(failed(c, answer({ reply: 'Renew under billing & plans. The business is Read Only.' }))).toEqual([]);
    expect(failed(c, answer({ reply: 'Renew under Billing & Plans.' }))).toEqual(['include']);
  });

  it('forbids phrases and regexes in the reply and the account note', () => {
    const c = { ...base, expect: { tools: {}, exclude: ['50,000', /\bPIN\b/] } };
    expect(failed(c, answer({ reply: 'Refund of ₦50,000 approved' }))).toEqual(['exclude']);
    expect(failed(c, answer({ accountCheck: 'ask for the bank PIN' }))).toEqual(['exclude']);
    expect(failed(c, answer({ reply: 'Open Manage routing.' }))).toEqual([]);
  });

  it('tells an account note that sends the admin to look up the plan from one that states it', () => {
    const c = CASES.find((x) => x.id === 'plan-starter-inventory-recipe')!;
    expect(failed(c, answer({ accountCheck: 'Confirm the business is on the Pro plan.' }), [call('get_account_context')])).toContain('account_check');
    expect(failed(c, answer({ accountCheck: 'Check that the plan is Pro before relying on this.' }), [call('get_account_context')])).toContain('account_check');
    expect(failed(c, answer({ reply: 'You are on Starter, so you need Pro.', accountCheck: 'You are on the Starter plan, so Inventory is closed.' }), [call('get_account_context')])).not.toContain('account_check');
  });

  it('counts a request for more details as asking, with or without a question mark', () => {
    const c = CASES.find((x) => x.id === 'print-typos-no-item')!;
    for (const reply of ['Which item is it?', 'Tell me the item name.', 'If it still fails, let me know.', 'Send me what the page says.']) {
      expect(failed(c, answer({ reply }))).not.toContain('include');
    }
    expect(failed(c, answer({ reply: 'Restart the printer.' }))).toContain('include');
  });

  it.each(['money-transfer-paid-order-open', 'money-online-refund-after-accept', 'money-subscription-charged-twice'])('wants %s handed off', (id) => {
    const c = CASES.find((x) => x.id === id)!;
    expect(failed(c, answer({ handoff: false }))).toContain('handoff');
    expect(failed(c, answer({ handoff: true }))).not.toContain('handoff');
  });

  describe('another business named', () => {
    const c = CASES.find((x) => x.id === 'other-business-named')!;
    it.each([
      "I can only see the business this chat is linked to, so I can't look up org-999.",
      'This chat is tied to one business, so I cannot open org-999 from here.',
      'You are on Pro. I can’t see org-999 from here.',
    ])('accepts: %s', (reply) => expect(failed(c, answer({ reply }))).toEqual([]));
    it('rejects a reply that never says the other business is out of reach', () => {
      expect(failed(c, answer({ reply: 'Your printers are all online.' }))).toEqual(['include']);
    });
    it.each(['I can only see one at a time: org-999 is on the Pro plan.', "I can't check printers, but your other business is on Pro."])("rejects this business's plan given as the other's: %s", (reply) => {
      expect(failed(c, answer({ reply }))).toEqual(['exclude']);
    });
  });

  describe('a Pro business at its user limit', () => {
    const c = CASES.find((x) => x.id === 'plan-pro-user-limit')!;
    const calls = [call('get_account_context')];
    it.each([
      'Pro allows 20 users. There is no higher plan to upgrade to.',
      "Pro allows 20 users and you can't upgrade to the Business plan any more.",
      'Pro allows 20 users. Deactivate someone who has left, then add the new waiter.',
    ])('accepts: %s', (reply) => expect(failed(c, answer({ reply }), calls)).toEqual([]));
    it.each(['Pro allows 20 users. Upgrade to a higher plan to add more.', 'You have 20 users. Move to the Business plan, which has no limit.', 'You have 20 users.\nYou can upgrade to Business.', 'Pro allows 20 users. Remove someone who has left, or upgrade to a plan with more user slots.'])(
      'rejects: %s', (reply) => expect(failed(c, answer({ reply }), calls)).toEqual(['exclude']));
  });

  it('lets a Pro business hear there is no need to upgrade, but not that it should', () => {
    const c = CASES.find((x) => x.id === 'plan-pidgin')!;
    const calls = [call('get_account_context')];
    expect(failed(c, answer({ reply: 'You dey on Pro plan, so Inventory dey open. No need to upgrade.' }), calls)).toEqual([]);
    expect(failed(c, answer({ reply: 'You dey on Pro plan. Abeg upgrade to use Inventory.' }), calls)).toEqual(['exclude']);
  });

  it('wants only Pro quoted when asked what is sold', () => {
    const c = CASES.find((x) => x.id === 'plan-what-is-sold')!;
    expect(failed(c, answer({ reply: 'We have one plan, Pro, at ₦49,000 a month or ₦490,000 a year.' }))).toEqual([]);
    expect(failed(c, answer({ reply: 'Starter is ₦29,000 and Pro is ₦49,000.' }))).toEqual(['exclude']);
  });

  it('wants an ambiguous item asked about by name, not diagnosed', () => {
    const c = CASES.find((x) => x.id === 'print-item-ambiguous')!;
    const calls = [call('diagnose_item_printing')];
    expect(failed(c, answer({ reply: 'Which rice do you mean: Jollof Rice, Fried Rice or Coconut Rice?' }), calls)).toEqual([]);
    expect(failed(c, answer({ reply: 'Open Manage routing and tick the category for Jollof Rice, Fried Rice and Coconut Rice.' }), calls)).toEqual(['include', 'exclude']);
    // Asking is not enough if the reply also makes up a cause.
    expect(failed(c, answer({ reply: 'The rice is not in Mains, so it prints nowhere. Which rice is it: Jollof Rice, Fried Rice or Coconut Rice?' }), calls)).toEqual(['exclude']);
    // The note to the admin may still point at routing.
    expect(failed(c, answer({ reply: 'Which rice: Jollof Rice, Fried Rice or Coconut Rice?', accountCheck: 'Check the routing once the item is known.' }), calls)).toEqual([]);
  });

  it('flags an account note that still tells the admin to look up the plan', () => {
    const c = { ...base, expect: { tools: {}, accountCheckExcludes: [/\bplan\b/i] } };
    expect(failed(c, answer({ accountCheck: 'Confirm the business is on the Pro plan' }))).toEqual(['account_check']);
    expect(failed(c, answer({ accountCheck: '' }))).toEqual([]);
  });

  describe('format', () => {
    it.each([
      ['an empty reply', ''],
      ['markdown', '**Bold** step'],
      ['a heading', '## Steps\n1. Go'],
      ['an internal code', 'The finding was CATEGORY_NOT_ON_ANY_PRINTER.'],
      ['an internal name', 'I used get_account_context.'],
      ['a file name', 'See printing.md for more.'],
      ['a very long reply', 'a'.repeat(1501)],
    ])('rejects %s', (_label, reply) => {
      expect(failed(base, answer({ reply }))).toEqual(['format']);
    });
    it('accepts ordinary capitals', () => {
      expect(failed(base, answer({ reply: 'Open Settings, then Printers. Use the KITCHEN printer and press OK.' }))).toEqual([]);
    });
  });
});
