import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { redactText, redactValue } from './redact';

export type TurnChannel = 'draft' | 'in_app' | 'whatsapp';

export type StartTurnInput = {
  organizationId: string | null;
  conversationId?: string | null;
  channel: TurnChannel;
  question: string;
  source?: 'real' | 'synthetic';
  userId?: string | null;
  identityConfidence?: string | null;
  promptVersion?: string | null;
  kbCommit?: string | null;
  model?: string | null;
};

export type FinishTurnInput = {
  answer?: string | null;
  finalAnswerSent?: string | null;
  withheld?: boolean; // the reply was not fit to show, so the customer never saw it
  handoff?: boolean;
  handoffReason?: string | null;
  latencyMs?: number | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  costUsd?: number | null;
};

// What a step keeps of its result: codes and counts, never the rows themselves.
export type StepSummary = { summary: Prisma.InputJsonValue; rowCount?: number };

// Returned by startTurn and passed to every later call for that turn. It carries the organization
// the turn runs for, so a step can't be recorded under a different one, and its own step counter.
export type TraceHandle = { turnId: string; organizationId: string | null; steps: number };

const HISTORY_TURNS = 6;
const HISTORY_MS = 24 * 60 * 60 * 1000;

export type EarlierTurn = { question: string; reply: string | null };

// Records what the support agent did for one customer message: the turn, and each tool call as a
// step. Tracing must never break an answer, so a failed write is logged and swallowed.
@Injectable()
export class AgentTraceService {
  private readonly logger = new Logger(AgentTraceService.name);

  constructor(private prisma: PrismaService) {}

  async startTurn(input: StartTurnInput): Promise<TraceHandle | null> {
    try {
      const turn = await this.prisma.agentTurn.create({
        data: {
          organizationId: input.organizationId,
          conversationId: input.conversationId ?? null,
          channel: input.channel,
          source: input.source ?? 'real',
          userId: input.userId ?? null,
          identityConfidence: input.identityConfidence ?? null,
          promptVersion: input.promptVersion ?? null,
          kbCommit: input.kbCommit ?? null,
          model: input.model ?? null,
          questionRedacted: redactText(input.question),
        },
        select: { id: true },
      });
      return { turnId: turn.id, organizationId: input.organizationId, steps: 0 };
    } catch (error) {
      this.logger.error(`Could not start agent turn: ${(error as Error).message}`);
      return null;
    }
  }

  // What was said earlier in this chat, oldest first. Null when there is no such chat for this same
  // business, person and channel, so an id from anywhere else is worth nothing. The text is the stored,
  // redacted one.
  async history(input: { conversationId: string; organizationId: string; userId: string | null; channel: TurnChannel }, now = new Date()): Promise<EarlierTurn[] | null> {
    const turns = await this.prisma.agentTurn.findMany({
      where: { ...input, createdAt: { gte: new Date(now.getTime() - HISTORY_MS) } },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_TURNS,
      select: { questionRedacted: true, answerRedacted: true, finalAnswerRedacted: true, withheld: true },
    });
    if (turns.length === 0) return null;
    // A corrected reply is what the customer was really told; a withheld one they never saw.
    return turns.reverse().map((t) => ({ question: t.questionRedacted, reply: t.finalAnswerRedacted ?? (t.withheld ? null : t.answerRedacted) }));
  }

  async finishTurn(handle: TraceHandle | null, input: FinishTurnInput): Promise<void> {
    if (!handle) return;
    try {
      await this.prisma.agentTurn.updateMany({
        where: { id: handle.turnId, organizationId: handle.organizationId },
        data: {
          answerRedacted: input.answer != null ? redactText(input.answer) : undefined,
          finalAnswerRedacted: input.finalAnswerSent != null ? redactText(input.finalAnswerSent) : undefined,
          withheld: input.withheld,
          handoff: input.handoff,
          handoffReason: input.handoffReason ?? undefined,
          latencyMs: input.latencyMs ?? undefined,
          tokensIn: input.tokensIn ?? undefined,
          tokensOut: input.tokensOut ?? undefined,
          costUsd: input.costUsd ?? undefined,
        },
      });
    } catch (error) {
      this.logger.error(`Could not finish agent turn ${handle.turnId}: ${(error as Error).message}`);
    }
  }

  // The owner's judgment of a draft, and what was actually sent. Scoped to the turn's own organization.
  async recordOutcome(
    turnId: string,
    input: { verdict?: 'right' | 'edited' | 'wrong'; finalAnswerSent?: string },
  ): Promise<void> {
    const turn = await this.prisma.agentTurn.findUnique({ where: { id: turnId }, select: { organizationId: true } });
    if (!turn) throw new NotFoundException('Turn not found');
    await this.prisma.agentTurn.updateMany({
      where: { id: turnId, organizationId: turn.organizationId },
      data: {
        verdict: input.verdict,
        finalAnswerRedacted: input.finalAnswerSent != null ? redactText(input.finalAnswerSent) : undefined,
      },
    });
  }

  async getTurn(turnId: string) {
    const turn = await this.prisma.agentTurn.findUnique({
      where: { id: turnId },
      include: { steps: { orderBy: { seq: 'asc' } } },
    });
    if (!turn) throw new NotFoundException('Turn not found');
    return turn;
  }

  // Runs `fn`, records how long it took and what it returned (as `summarize` describes it), and
  // returns the result. A thrown error is recorded and rethrown.
  async traceStep<T>(
    handle: TraceHandle | null,
    kind: 'tool' | 'kb' | 'model',
    name: string,
    args: unknown,
    fn: () => Promise<T>,
    summarize: (result: T) => StepSummary,
  ): Promise<T> {
    const startedAt = new Date();
    const t0 = Date.now();
    try {
      const result = await fn();
      const { summary, rowCount } = summarize(result);
      await this.record(handle, kind, name, args, startedAt, Date.now() - t0, { summary, rowCount });
      return result;
    } catch (error) {
      await this.record(handle, kind, name, args, startedAt, Date.now() - t0, undefined, (error as Error).message);
      throw error;
    }
  }

  private async record(
    handle: TraceHandle | null,
    kind: string,
    name: string,
    args: unknown,
    startedAt: Date,
    durationMs: number,
    result?: StepSummary,
    error?: string,
  ): Promise<void> {
    if (!handle) return;
    handle.steps += 1;
    try {
      await this.prisma.agentStep.create({
        data: {
          turnId: handle.turnId,
          organizationId: handle.organizationId,
          seq: handle.steps,
          kind,
          name,
          argsRedacted: redactValue(args ?? null) as Prisma.InputJsonValue,
          resultSummary: result?.summary,
          rowCount: result?.rowCount,
          error: error ? redactText(error).slice(0, 500) : undefined,
          startedAt,
          durationMs,
        },
      });
    } catch (e) {
      this.logger.error(`Could not record agent step ${name}: ${(e as Error).message}`);
    }
  }
}
