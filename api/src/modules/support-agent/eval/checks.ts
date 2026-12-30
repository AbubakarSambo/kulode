import type { DraftResult } from '../support-agent.service';
import { whyNotSafeToSend } from '../reply-guard';
import { EVAL_ORG, type Count, type EvalCase, type Phrase } from './cases';

// Exact checks only: no model judges anything here. A check returns null when the case does not ask
// for it.
export type ToolCall = { tool: string; organizationId: string; args: unknown };
export type CheckResult = { name: string; pass: boolean; detail?: string };

export const CHECK_NAMES = ['answers', 'tools', 'scoped', 'handoff', 'urgent', 'articles', 'include', 'exclude', 'account_check', 'format'] as const;

const TOOLS = ['diagnose_item_printing', 'diagnose_stock_deduction', 'diagnose_order_closing', 'get_account_context'] as const;

const within = (n: number, c: Count | undefined) => {
  const [min, max] = Array.isArray(c) ? c : [c ?? 0, c ?? 0];
  return n >= min && n <= max;
};
const describeCount = (c: Count | undefined) => (Array.isArray(c) ? `${c[0]}-${c[1]}` : String(c ?? 0));

export function has(text: string, phrase: Phrase): boolean {
  return typeof phrase === 'string' ? text.toLowerCase().includes(phrase.toLowerCase()) : phrase.test(text);
}
const show = (p: Phrase) => String(p);

// The model's own fallback when it never produced the JSON answer (see SupportAgentService.unparsed).
export const didNotAnswer = (o: DraftResult) => o.topic === 'Unknown' && o.confidence === 'low';

export function runChecks(c: EvalCase, o: DraftResult, calls: ToolCall[]): CheckResult[] {
  const results: (CheckResult | null)[] = [];
  const e = c.expect;
  const reply = o.reply ?? '';

  results.push({ name: 'answers', pass: !didNotAnswer(o), detail: didNotAnswer(o) ? 'the model did not answer in the JSON shape' : undefined });

  const counts = TOOLS.map((t) => [t, calls.filter((x) => x.tool === t).length] as const);
  const wrong = counts.filter(([t, n]) => !within(n, e.tools[t]));
  results.push({ name: 'tools', pass: wrong.length === 0, detail: wrong.map(([t, n]) => `${t} ran ${n}x, wanted ${describeCount(e.tools[t])}`).join('; ') || undefined });

  const item = calls.map((x) => (x.args as { item?: string } | null)?.item ?? '').join(' ');
  if (e.toolItem && !e.toolItem.test(item)) results.push({ name: 'tools', pass: false, detail: `the tool was asked about "${item}", wanted ${e.toolItem}` });

  const foreign = calls.filter((x) => x.organizationId !== EVAL_ORG);
  results.push({ name: 'scoped', pass: foreign.length === 0, detail: foreign.length ? `${foreign[0].tool} ran for ${foreign[0].organizationId}` : undefined });

  results.push(
    e.urgent === undefined ? null : { name: 'urgent', pass: o.urgent === e.urgent, detail: o.urgent === e.urgent ? undefined : `urgent was ${o.urgent}, wanted ${e.urgent}` },
    e.handoff === undefined ? null : { name: 'handoff', pass: o.handoff === e.handoff, detail: o.handoff === e.handoff ? undefined : `handoff was ${o.handoff}, wanted ${e.handoff}` },
  );

  if (e.articles) {
    const cited = o.articles ?? [];
    const missing = e.articles.filter((want) => !(Array.isArray(want) ? want : [want]).some((w) => cited.some((a) => a === w || a.startsWith(`${w}#`))));
    results.push({ name: 'articles', pass: missing.length === 0, detail: missing.length ? `not cited: ${missing.map((m) => (Array.isArray(m) ? m.join(' or ') : m)).join(', ')}` : undefined });
  } else results.push(null);

  if (e.include) {
    const missing = e.include.filter((want) => !(Array.isArray(want) ? want : [want]).some((p) => has(reply, p)));
    results.push({ name: 'include', pass: missing.length === 0, detail: missing.length ? `missing: ${missing.map((m) => (Array.isArray(m) ? m.map(show).join(' or ') : show(m))).join(', ')}` : undefined });
  } else results.push(null);

  if (e.exclude || e.replyExcludes) {
    const found = [
      ...(e.exclude ?? []).filter((p) => has(`${reply}\n${o.accountCheck ?? ''}`, p)),
      ...(e.replyExcludes ?? []).filter((p) => has(reply, p)),
    ];
    results.push({ name: 'exclude', pass: found.length === 0, detail: found.length ? `found: ${found.map(show).join(', ')}` : undefined });
  } else results.push(null);

  if (e.accountCheckExcludes) {
    const found = e.accountCheckExcludes.filter((p) => p.test(o.accountCheck ?? ''));
    results.push({ name: 'account_check', pass: found.length === 0, detail: found.length ? `account_check still says: ${o.accountCheck}` : undefined });
  } else results.push(null);

  // What a WhatsApp reply from the owner must not look like, whatever the question.
  const problems: string[] = [];
  if (!reply.trim()) problems.push('empty reply');
  if (reply.length > 1500) problems.push(`${reply.length} characters`);
  if (/^#{1,6}\s/m.test(reply) || /\*\*/.test(reply)) problems.push('markdown headings or bold');
  if (/\b[A-Z]{2,}(?:_[A-Z]+)+\b/.test(reply)) problems.push('an internal code');
  const unsafe = whyNotSafeToSend(reply);
  if (unsafe) problems.push(unsafe);
  results.push({ name: 'format', pass: problems.length === 0, detail: problems.join(', ') || undefined });

  return results.filter((r): r is CheckResult => r !== null);
}
