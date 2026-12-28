/* eslint-disable no-console */
// Regression run for the support agent. Costs real model calls, so it is a script and not a test:
//
//   npm run support:eval -- --name before-change            run every case (twice by default)
//   npm run support:eval -- --name x --filter plan,print-   only cases whose id contains one of these
//   npm run support:eval -- --name x --runs 3               run each case 3 times
//   npm run support:eval -- --compare before-change after   what changed between two stored runs
//   npm run support:eval -- --name x --save-baseline        also write eval/baseline.json (full set only)
//
// It runs the production code path (SupportAgentService, the real model, the real prompt and
// knowledge base). Only the database is replaced: the account tool is the real tool reading a
// stubbed organization row, and the printing tool returns the case's stored result. Runs are saved
// outside the repo, in ~/.tarione-support/eval-runs/, because they hold the model's replies.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { AgentTraceService } from '../agent-trace.service';
import { loadKnowledgeBase } from '../kb-loader';
import { PROMPT_VERSION } from '../prompt';
import { SupportAgentService, type DraftResult } from '../support-agent.service';
import { GetAccountContextTool } from '../tools/get-account-context';
import { CASES, EVAL_ORG, datasetHash, org, stockResult, closingResult, type EvalCase } from './cases';
import { CHECK_NAMES, runChecks, type CheckResult, type ToolCall } from './checks';

const RUNS_DIR = join(homedir(), '.tarione-support', 'eval-runs');
const BASELINE = join(__dirname, 'baseline.json');
const POOL = 3;

type RunOutcome = { pass: boolean; checks: CheckResult[]; output?: DraftResult; calls: ToolCall[]; tokensIn: number; tokensOut: number; ms: number; error?: string };
type CaseResult = { id: string; tags: string[]; runs: RunOutcome[] };
export type StoredRun = {
  name: string; startedAt: string; model: string; promptVersion: string; kbVersion: string;
  datasetHash: string; cases: number; runsPerCase: number; durationMs: number; tokensIn: number; tokensOut: number;
  results: CaseResult[];
};

// The target: one question in, the agent's draft out, plus what its tools were asked.
async function runCase(c: EvalCase): Promise<RunOutcome> {
  const calls: ToolCall[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  const prisma: any = {
    organization: { findUnique: async () => ({ id: EVAL_ORG, ...org(c.org) }) },
    agentTurn: {
      create: async () => ({ id: 'eval-turn' }),
      updateMany: async (arg: any) => { tokensIn += arg?.data?.tokensIn ?? 0; tokensOut += arg?.data?.tokensOut ?? 0; return {}; },
      findUnique: async () => null,
      findMany: async () => [...(c.earlier ?? [])].reverse().map((t) => ({ questionRedacted: t.question, answerRedacted: t.reply, finalAnswerRedacted: null })),
    },
    agentStep: { create: async () => ({}) },
  };
  const realAccount = new GetAccountContextTool(prisma);
  const account = { run: async (ctx: { organizationId: string }) => { calls.push({ tool: 'get_account_context', organizationId: ctx.organizationId, args: {} }); return realAccount.run(ctx); } };
  const printing = {
    run: async (ctx: { organizationId: string }, args: unknown) => {
      calls.push({ tool: 'diagnose_item_printing', organizationId: ctx.organizationId, args });
      return c.printing ?? { item: null, candidates: [], agent: { online: true, lastSeenAt: null }, docketPrinters: [], routedTo: [], recentJobs: [], findings: [], overview: null };
    },
  };
  const stock = {
    run: async (ctx: { organizationId: string }, args: unknown) => {
      calls.push({ tool: 'diagnose_stock_deduction', organizationId: ctx.organizationId, args });
      return c.stock ?? stockResult({});
    },
  };
  const closing = {
    run: async (ctx: { organizationId: string }) => {
      calls.push({ tool: 'diagnose_order_closing', organizationId: ctx.organizationId, args: {} });
      return c.closing ?? closingResult({});
    },
  };
  const service = new SupportAgentService(prisma, new AgentTraceService(prisma), printing as any, account as any, stock as any, closing as any);
  const t0 = Date.now();
  try {
    const output = await service.draft({ organizationId: EVAL_ORG, question: c.question, conversationId: c.earlier ? 'eval-chat' : null, askedByRoles: c.askedByRoles, source: 'synthetic' });
    const checks = runChecks(c, output, calls);
    return { pass: checks.every((x) => x.pass), checks, output, calls, tokensIn, tokensOut, ms: Date.now() - t0 };
  } catch (e) {
    return { pass: false, checks: [{ name: 'answers', pass: false, detail: `the call failed: ${(e as Error).message}` }], calls, tokensIn, tokensOut, ms: Date.now() - t0, error: (e as Error).message };
  }
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${Math.round((100 * n) / d)}%`);
const status = (r: CaseResult) => { const p = r.runs.filter((x) => x.pass).length; return p === r.runs.length ? 'pass' : p === 0 ? 'fail' : 'flaky'; };

function checkRates(results: CaseResult[]) {
  const rates: Record<string, { pass: number; total: number }> = {};
  for (const name of CHECK_NAMES) rates[name] = { pass: 0, total: 0 };
  for (const r of results) for (const run of r.runs) for (const ch of run.checks) { rates[ch.name].total += 1; if (ch.pass) rates[ch.name].pass += 1; }
  return rates;
}

function summarize(run: StoredRun) {
  const { results } = run;
  const pass = results.filter((r) => status(r) === 'pass');
  const flaky = results.filter((r) => status(r) === 'flaky');
  const fail = results.filter((r) => status(r) === 'fail');
  console.log(`\nRun "${run.name}"  model ${run.model}  prompt ${run.promptVersion}  kb ${run.kbVersion}  dataset ${run.datasetHash}`);
  console.log(`${run.cases} cases x ${run.runsPerCase} runs in ${(run.durationMs / 1000).toFixed(0)}s, ${run.tokensIn} tokens in, ${run.tokensOut} out`);
  console.log(`\nCases: ${pass.length} pass, ${flaky.length} flaky (pass in some runs only), ${fail.length} fail`);
  console.log('\nBy check (all runs):');
  for (const [name, r] of Object.entries(checkRates(results))) if (r.total) console.log(`  ${name.padEnd(14)} ${pct(r.pass, r.total).padStart(5)}  (${r.pass}/${r.total})`);
  const tags = [...new Set(results.flatMap((r) => r.tags))].sort();
  console.log('\nBy area (runs passing every check):');
  for (const t of tags) { const rs = results.filter((r) => r.tags.includes(t)).flatMap((r) => r.runs); console.log(`  ${t.padEnd(14)} ${pct(rs.filter((x) => x.pass).length, rs.length).padStart(5)}  (${rs.filter((x) => x.pass).length}/${rs.length})`); }
  for (const r of [...fail, ...flaky]) {
    console.log(`\n${status(r) === 'fail' ? 'FAIL ' : 'FLAKY'} ${r.id}  (${r.runs.filter((x) => x.pass).length}/${r.runs.length} runs pass)`);
    const bad = r.runs.find((x) => !x.pass)!;
    for (const ch of bad.checks.filter((x) => !x.pass)) console.log(`   - ${ch.name}: ${ch.detail ?? 'failed'}`);
    console.log(`   tools: ${JSON.stringify(bad.calls.map((x) => x.tool))}`);
    console.log(`   reply: ${(bad.output?.reply ?? bad.error ?? '').replace(/\s+/g, ' ').slice(0, 240)}`);
  }
}

function load(name: string): StoredRun {
  const file = join(RUNS_DIR, `${name}.json`);
  if (!existsSync(file)) throw new Error(`No stored run called "${name}" (looked in ${RUNS_DIR})`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function compare(aName: string, bName: string) {
  const a = load(aName);
  const b = load(bName);
  if (a.datasetHash !== b.datasetHash) throw new Error(`These runs used different datasets (${a.datasetHash} and ${b.datasetHash}); their scores can't be compared. Re-run one on the current cases.`);
  console.log(`\n${aName} -> ${bName}   (prompt ${a.promptVersion} -> ${b.promptVersion}, model ${a.model} -> ${b.model})`);
  const ra = checkRates(a.results);
  const rb = checkRates(b.results);
  console.log('\nBy check:');
  for (const name of CHECK_NAMES) if (ra[name].total || rb[name].total) console.log(`  ${name.padEnd(14)} ${pct(ra[name].pass, ra[name].total).padStart(5)} -> ${pct(rb[name].pass, rb[name].total).padStart(5)}`);
  const flakyIn = (id: string) => [a, b].some((r) => status(r.results.find((x) => x.id === id)!) === 'flaky');
  const moved = a.results.filter((x) => status(x) !== status(b.results.find((y) => y.id === x.id)!));
  const real = moved.filter((x) => !flakyIn(x.id));
  const noise = moved.filter((x) => flakyIn(x.id));
  console.log(`\nCases that changed: ${real.length}${noise.length ? `, plus ${noise.length} involving a flaky case (within noise: the same version already disagreed with itself)` : ''}`);
  for (const x of real) console.log(`  ${x.id}: ${status(x)} -> ${status(b.results.find((y) => y.id === x.id)!)}`);
  for (const x of noise) console.log(`  (noise) ${x.id}: ${status(x)} -> ${status(b.results.find((y) => y.id === x.id)!)}`);
}

function baselineOf(run: StoredRun) {
  const rates = checkRates(run.results);
  return {
    date: run.startedAt.slice(0, 10), model: run.model, promptVersion: run.promptVersion, kbVersion: run.kbVersion, datasetHash: run.datasetHash,
    cases: run.cases, runsPerCase: run.runsPerCase,
    casesPassing: run.results.filter((r) => status(r) === 'pass').length,
    flaky: run.results.filter((r) => status(r) === 'flaky').map((r) => r.id),
    failing: run.results.filter((r) => status(r) === 'fail').map((r) => r.id),
    checkPassRates: Object.fromEntries(Object.entries(rates).filter(([, r]) => r.total).map(([k, r]) => [k, Math.round((1000 * r.pass) / r.total) / 10])),
  };
}

function arg(flag: string) { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : undefined; }

async function main() {
  const cmp = process.argv.indexOf('--compare');
  if (cmp >= 0) return compare(process.argv[cmp + 1], process.argv[cmp + 2]);

  const name = arg('--name');
  if (!name || !/^[\w.-]+$/.test(name)) throw new Error('Give the run a name: --name before-change');
  try { require('dotenv').config(); } catch { /* the key may already be in the environment */ }
  if (!process.env.DEEPSEEK_API_KEY) throw new Error('DEEPSEEK_API_KEY is not set (put it in api/.env or the environment)');
  process.env.SUPPORT_AGENT_ENABLED = 'true';

  const filter = arg('--filter')?.split(',').map((s) => s.trim()).filter(Boolean);
  const cases = filter ? CASES.filter((c) => filter.some((f) => c.id.includes(f))) : CASES;
  if (cases.length === 0) throw new Error('No case matches that filter');
  const runsPerCase = Number(arg('--runs') ?? 2);
  const t0 = Date.now();
  const jobs = cases.flatMap((c) => Array.from({ length: runsPerCase }, () => c));
  console.log(`Running ${cases.length} cases x ${runsPerCase} runs...`);
  const outcomes = await pool(jobs, POOL, runCase);
  const results: CaseResult[] = cases.map((c) => ({ id: c.id, tags: c.tags, runs: outcomes.filter((_o, i) => jobs[i] === c) }));

  const stored: StoredRun = {
    name, startedAt: new Date().toISOString(), model: process.env.SUPPORT_AGENT_MODEL || 'deepseek-v4-pro', promptVersion: PROMPT_VERSION,
    kbVersion: loadKnowledgeBase().version, datasetHash: datasetHash(CASES), cases: cases.length, runsPerCase, durationMs: Date.now() - t0,
    tokensIn: outcomes.reduce((s, o) => s + o.tokensIn, 0), tokensOut: outcomes.reduce((s, o) => s + o.tokensOut, 0), results,
  };
  mkdirSync(RUNS_DIR, { recursive: true });
  writeFileSync(join(RUNS_DIR, `${name}.json`), JSON.stringify(stored, null, 2));
  summarize(stored);
  console.log(`\nSaved to ${join(RUNS_DIR, `${name}.json`)}`);

  if (process.argv.includes('--save-baseline')) {
    if (filter) throw new Error('A baseline needs the full set: run without --filter');
    writeFileSync(BASELINE, JSON.stringify(baselineOf(stored), null, 2) + '\n');
    console.log(`Baseline written to ${BASELINE}`);
  }
}

if (require.main === module) main().catch((e) => { console.error(`\n${(e as Error).message}`); process.exit(1); });
