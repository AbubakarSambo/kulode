import { Injectable, Logger, NotFoundException, ServiceUnavailableException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import OpenAI from 'openai';
import type { RoleName } from '../../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AgentTraceService, EarlierTurn, StepSummary, TraceHandle } from './agent-trace.service';
import { limitForAsker } from './asker-view';
import { loadKnowledgeBase } from './kb-loader';
import { businessBlock, INSTRUCTIONS, PROMPT_VERSION, TOOL_DEFINITIONS } from './prompt';
import { maskForModel } from './redact';
import { whyNotSafeToSend } from './reply-guard';
import { DiagnoseItemPrintingTool, summarizeDiagnosis } from './tools/diagnose-item-printing';
import { DiagnoseOrderClosingTool, summarizeOrderClosing } from './tools/diagnose-order-closing';
import { DiagnoseStockDeductionTool, summarizeStockDiagnosis } from './tools/diagnose-stock-deduction';
import { GetAccountContextTool, summarizeAccountContext } from './tools/get-account-context';

const DEFAULT_MODEL = 'deepseek-v4-pro';
const MAX_ROUNDS = 4;
const MAX_QUESTION_LENGTH = 2000;
const UNPARSED_TOPIC = 'Unknown'; // the model never gave the JSON answer; its raw text is for a person only

export type DraftInput = { organizationId: string; question: string; channel?: 'draft' | 'in_app'; askedByRoles?: RoleName[]; conversationId?: string | null; userId?: string | null; source?: 'real' | 'synthetic' };

export type DraftResult = {
  turnId: string | null;
  // Send it back with the next message to continue this chat.
  conversationId?: string | null;
  topic: string;
  reply: string;
  articles: string[];
  accountCheck: string;
  handoff: boolean;
  handoffReason: string;
  // False only when a hand-off can wait a few minutes; see SupportHandoverService.schedule.
  urgent: boolean;
  confidence: 'high' | 'medium' | 'low';
  toolsUsed: string[];
  // False when the reply failed the code check in reply-guard.ts. A person may read it, but nothing may
  // send it to a customer.
  safeToSend: boolean;
};

type Chat = OpenAI.Chat.Completions.ChatCompletionMessageParam;

type ModelAnswer = {
  topic: string;
  reply: string;
  articles: string[];
  account_check: string;
  handoff: boolean;
  handoff_reason: string;
  urgent?: unknown;
  confidence: 'high' | 'medium' | 'low';
};

function validAnswer(d: any): d is ModelAnswer {
  return (
    d &&
    typeof d.topic === 'string' &&
    typeof d.reply === 'string' &&
    d.reply.trim() !== '' &&
    Array.isArray(d.articles) &&
    d.articles.every((a: unknown) => typeof a === 'string') &&
    typeof d.account_check === 'string' &&
    typeof d.handoff === 'boolean' &&
    typeof d.handoff_reason === 'string' &&
    ['high', 'medium', 'low'].includes(d.confidence)
  );
}

function parseAnswer(content: string): ModelAnswer | null {
  const text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const attempt = (candidate: string): ModelAnswer | null => {
    try {
      const parsed = JSON.parse(candidate);
      return validAnswer(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };
  const whole = attempt(text);
  if (whole) return whole;
  // The model sometimes wraps the object in a sentence ("Here is the answer: {...}"): take the
  // outermost braces. Prose with no valid answer object in it is still not an answer.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? attempt(text.slice(start, end + 1)) : null;
}

// The same arguments written in a different key order or with different spacing are the same call.
function normalizeArgs(raw: string): string {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return JSON.stringify(Object.fromEntries(Object.entries(parsed).sort(([a], [b]) => a.localeCompare(b))));
    }
    return JSON.stringify(parsed);
  } catch {
    return raw;
  }
}

// Earlier messages go in the user message, after the cached instructions and knowledge base. They are
// cleaned like a new one, and a reply that failed the code check is not repeated to the model.
function earlierBlock(turns: EarlierTurn[]): string {
  if (turns.length === 0) return '';
  return (
    turns
      .map(({ question, reply }) => {
        const said = reply && !whyNotSafeToSend(reply) ? reply : '(no reply)';
        return `<earlier_message>\n${maskForModel(question)}\n</earlier_message>\n<earlier_reply>\n${maskForModel(said)}\n</earlier_reply>`;
      })
      .join('\n') + '\n\n'
  );
}

// Draft mode: a platform admin pastes a customer's question and names the business it is about; the
// agent answers from the knowledge base and from read-only tools that read only that business. A
// person reads every draft. The in-app chat (support-chat.service.ts) uses the same path with channel
// 'in_app' and decides there what the customer may see.
@Injectable()
export class SupportAgentService {
  private readonly logger = new Logger(SupportAgentService.name);
  private llm: OpenAI | null = null;

  constructor(
    private prisma: PrismaService,
    private trace: AgentTraceService,
    private diagnoseItemPrinting: DiagnoseItemPrintingTool,
    private accountContext: GetAccountContextTool,
    private diagnoseStockDeduction: DiagnoseStockDeductionTool,
    private diagnoseOrderClosing: DiagnoseOrderClosingTool,
  ) {}

  // Created on first use, so a missing key can't stop the API from booting (see AiService).
  private client(): OpenAI {
    if (!this.llm) {
      if (!process.env.DEEPSEEK_API_KEY) {
        throw new ServiceUnavailableException('The support agent is not configured on this environment (DEEPSEEK_API_KEY missing)');
      }
      this.llm = new OpenAI({ apiKey: process.env.DEEPSEEK_API_KEY, baseURL: 'https://api.deepseek.com' });
    }
    return this.llm;
  }

  async draft(input: DraftInput): Promise<DraftResult> {
    // The kill switch: off unless SUPPORT_AGENT_ENABLED=true. Nothing is read or written when off.
    if (process.env.SUPPORT_AGENT_ENABLED !== 'true') {
      throw new ServiceUnavailableException('The support agent is switched off');
    }
    const question = (input.question ?? '').trim();
    if (question.length === 0 || question.length > MAX_QUESTION_LENGTH) {
      throw new BadRequestException(`The question must be 1 to ${MAX_QUESTION_LENGTH} characters`);
    }
    const org = await this.prisma.organization.findUnique({ where: { id: input.organizationId }, select: { id: true, posMode: true, enabledModules: true } });
    if (!org) throw new NotFoundException('Organization not found');

    const kb = loadKnowledgeBase();
    const model = process.env.SUPPORT_AGENT_MODEL || DEFAULT_MODEL;
    const earlier = await this.earlier(input, org.id);
    const conversationId = earlier ? input.conversationId! : randomUUID();
    const inApp = input.channel === 'in_app';
    const handle = await this.trace.startTurn({
      organizationId: org.id,
      conversationId,
      channel: input.channel ?? 'draft',
      question,
      source: input.source ?? 'real',
      userId: input.userId ?? null,
      promptVersion: PROMPT_VERSION,
      kbCommit: kb.version,
      model,
    });

    const t0 = Date.now();
    const tokens = { in: 0, out: 0 };
    const toolsUsed: string[] = [];
    let result: DraftResult;

    try {
      // Instructions and knowledge base first and unchanging, so the provider's prefix cache serves them.
      const messages: Chat[] = [
        { role: 'system', content: `${INSTRUCTIONS}\n\n<knowledge_base>\n${kb.text}\n</knowledge_base>` },
        { role: 'user', content: `${businessBlock(org, input.askedByRoles)}\n\n${earlierBlock(earlier ?? [])}<customer_message>\n${maskForModel(question)}\n</customer_message>` },
      ];
      result = this.guarded(await this.loop(handle, org.id, model, messages, tokens, toolsUsed, input.askedByRoles));
      // Nobody reads an in-app reply first, so an unsure one also goes to a person.
      if (inApp && result.confidence === 'low' && !result.handoff) result = { ...result, handoff: true, handoffReason: 'The agent was not sure of its answer' };
    } catch (error) {
      await this.trace.finishTurn(handle, { withheld: true, handoff: true, handoffReason: 'The agent failed', latencyMs: Date.now() - t0, tokensIn: tokens.in, tokensOut: tokens.out });
      // A customer's question must still reach a person, so the turn is handed back instead of lost.
      if (inApp && handle) {
        this.logger.error(`The agent failed on turn ${handle.turnId}: ${(error as Error).message}`);
        return { ...this.unparsed('', toolsUsed, 'The agent failed'), turnId: handle.turnId, conversationId };
      }
      throw error;
    }

    await this.trace.finishTurn(handle, {
      answer: result.reply,
      withheld: !result.safeToSend,
      handoff: result.handoff,
      handoffReason: result.handoffReason,
      latencyMs: Date.now() - t0,
      tokensIn: tokens.in,
      tokensOut: tokens.out,
    });
    // Without a stored turn there is nothing to continue from.
    return { ...result, turnId: handle?.turnId ?? null, conversationId: handle ? conversationId : null };
  }

  private async earlier(input: DraftInput, organizationId: string): Promise<EarlierTurn[] | null> {
    if (!input.conversationId) return null;
    try {
      return await this.trace.history({ conversationId: input.conversationId, organizationId, userId: input.userId ?? null, channel: input.channel ?? 'draft' });
    } catch (error) {
      this.logger.warn(`Could not read the earlier messages: ${(error as Error).message}`);
      return null;
    }
  }

  private async loop(
    handle: TraceHandle | null,
    organizationId: string,
    model: string,
    messages: Chat[],
    tokens: { in: number; out: number },
    toolsUsed: string[],
    roles?: RoleName[],
  ): Promise<DraftResult> {
    let asked = false; // the format reminder is sent at most once per turn
    let forceJson = false; // set with the reminder: the next call must answer in JSON mode
    const seen = new Map<string, string>(); // tool name + arguments -> the result already sent to the model
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      const response = await this.trace.traceStep(
        handle,
        'model',
        model,
        { round },
        // After a plain-words answer the retry asks for JSON mode and offers no tools: it only has to
        // put the same answer into the required shape, and JSON mode makes prose impossible.
        () => this.client().chat.completions.create({ model, messages, max_tokens: 16000, ...(forceJson ? { response_format: { type: 'json_object' as const } } : { tools: TOOL_DEFINITIONS }) }),
        (r) => ({
          summary: {
            round,
            toolCalls: r.choices[0]?.message?.tool_calls?.length ?? 0,
            tokensIn: r.usage?.prompt_tokens ?? 0,
            tokensOut: r.usage?.completion_tokens ?? 0,
          },
        }),
      );
      tokens.in += response.usage?.prompt_tokens ?? 0;
      tokens.out += response.usage?.completion_tokens ?? 0;

      const message = response.choices[0]?.message;
      const calls = message?.tool_calls?.filter((c) => c.type === 'function') ?? [];

      if (!message || calls.length === 0) {
        const parsed = parseAnswer(message?.content ?? '');
        if (parsed) {
          return {
            turnId: null,
            topic: parsed.topic,
            reply: parsed.reply,
            articles: parsed.articles,
            accountCheck: parsed.account_check,
            handoff: parsed.handoff,
            handoffReason: parsed.handoff_reason,
            urgent: parsed.urgent !== false,
            confidence: parsed.confidence,
            toolsUsed,
            safeToSend: true, // decided by guarded()
          };
        }
        // The model sometimes answers in plain words after using a tool. Ask once for the JSON object.
        if (!asked && message?.content?.trim() && round < MAX_ROUNDS) {
          asked = true;
          forceJson = true;
          messages.push({ role: 'assistant', content: message.content });
          messages.push({
            role: 'user',
            content: 'That was not the required format. Reply again with only the JSON object described in the instructions, with the same content.',
          });
          continue;
        }
        return this.unparsed(message?.content ?? '', toolsUsed, 'The model did not answer in the expected format');
      }

      messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: message.tool_calls });
      for (const call of calls) {
        // The same tool with the same arguments runs once per draft, whether the model asks twice in
        // one reply or again in a later round. A repeat gets the first result back (every call the
        // model makes still needs an answer), and a tool that failed is not retried.
        const key = `${call.function.name}:${normalizeArgs(call.function.arguments)}`;
        let content = seen.get(key);
        if (content === undefined) {
          toolsUsed.push(call.function.name);
          content = await this.runTool(handle, organizationId, call.function.name, call.function.arguments, roles);
          seen.set(key, content);
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content });
      }
    }
    return this.unparsed('', toolsUsed, 'The agent used all its tool rounds without an answer');
  }

  // A reply that fails the code check becomes a hand-off, so a person looks at it.
  private guarded(result: DraftResult): DraftResult {
    const why = whyNotSafeToSend(result.reply);
    if (!why) return { ...result, safeToSend: result.reply !== '' && result.topic !== UNPARSED_TOPIC };
    this.logger.warn(`A draft was held back: ${why}`);
    return { ...result, safeToSend: false, handoff: true, urgent: true, handoffReason: [`The reply was held back because ${why}`, result.handoffReason].filter(Boolean).join('. '), confidence: 'low' };
  }

  // The business comes from the request, never from the model's arguments.
  private async runTool(handle: TraceHandle | null, organizationId: string, name: string, rawArgs: string, roles?: RoleName[]): Promise<string> {
    let args: unknown;
    try {
      args = rawArgs ? JSON.parse(rawArgs) : {};
    } catch {
      return JSON.stringify({ error: 'The arguments were not valid JSON' });
    }
    // Each tool gets only the business from the request. get_account_context and
    // diagnose_order_closing take no input at all.
    const tools: Record<string, { run: () => Promise<unknown>; summarize: (result: any) => StepSummary }> = {
      diagnose_item_printing: { run: () => this.diagnoseItemPrinting.run({ organizationId }, args), summarize: summarizeDiagnosis },
      diagnose_stock_deduction: { run: () => this.diagnoseStockDeduction.run({ organizationId }, args), summarize: summarizeStockDiagnosis },
      diagnose_order_closing: { run: () => this.diagnoseOrderClosing.run({ organizationId }), summarize: summarizeOrderClosing },
      get_account_context: { run: () => this.accountContext.run({ organizationId }), summarize: summarizeAccountContext },
    };
    const tool = Object.prototype.hasOwnProperty.call(tools, name) ? tools[name] : undefined;
    if (!tool) {
      return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
    try {
      const result = await this.trace.traceStep(handle, 'tool', name, args, tool.run, tool.summarize);
      return JSON.stringify(limitForAsker(name, result, roles));
    } catch (error) {
      this.logger.warn(`Tool ${name} failed: ${(error as Error).message}`);
      return JSON.stringify({ error: 'The tool failed. Do not guess; hand off if this is needed to answer.' });
    }
  }

  private unparsed(content: string, toolsUsed: string[], reason: string): DraftResult {
    return {
      turnId: null,
      topic: UNPARSED_TOPIC,
      reply: content.trim(),
      articles: [],
      accountCheck: '',
      handoff: true,
      handoffReason: reason,
      urgent: true,
      confidence: 'low',
      toolsUsed,
      safeToSend: false,
    };
  }
}
