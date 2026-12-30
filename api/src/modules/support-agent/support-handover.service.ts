import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';

// Must be approved in Meta under this name (Utility, English). The approved wording is in
// docs/kb/PLAN.md; values: business, who asked, question, what was checked, why, reference.
export const HANDOVER_TEMPLATE = 'support_handover_v1';

// Meta limits a template message to 1,024 characters, wording included, so each value is capped.
const LIMITS = { business: 60, askedBy: 80, question: 290, checked: 170, reason: 130 };

// How long a hand-off that can wait is held, so the customer can sort it out in the chat first.
export const HANDOVER_DELAY_MS = 5 * 60_000;
// An alert that keeps failing to send is given up on after this.
const GIVE_UP_AFTER_MS = 2 * 60 * 60_000;

export type HandoverResult = { sent: boolean; reason?: 'off' | 'no_number' | 'not_a_handoff' | 'already_sent' | 'failed' };

function fit(text: string | null | undefined, max: number, fallback: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback; // Meta rejects an empty value
  return clean.length <= max ? clean : `${clean.slice(0, max - 3).trimEnd()}...`;
}

const words = (code: string) => code.toLowerCase().replace(/_/g, ' ');

type Summary = Record<string, any>;

const orders = (n: number) => `${n} order${n === 1 ? '' : 's'}`;

// What a check found, in words the owner can act on. Built from the counts the trace keeps.
export function describeCheck(name: string, error: string | null, s: Summary): string {
  const subject: Record<string, string> = { diagnose_item_printing: 'Printing', diagnose_stock_deduction: 'Stock', diagnose_order_closing: 'Orders closing', get_account_context: 'Plan' };
  const label = subject[name] ?? words(name);
  if (error) return `${label}: the check failed`;
  if (name === 'diagnose_order_closing' && typeof s.total === 'number') {
    const parts = [
      s.byMoniepoint > 0 && `Moniepoint closed ${s.byMoniepoint} of ${orders(s.total)} in the last 7 days`,
      s.byPaystackLink > 0 && `Paystack closed ${s.byPaystackLink}`,
      s.byStaff > 0 && `staff closed ${s.byStaff}`,
      s.waitingForPayment > 0 && `${orders(s.waitingForPayment)} waiting for payment`,
      s.moniepointConnected === false && 'Moniepoint is not connected',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : 'No orders closed in the last 7 days';
  }
  if (name === 'get_account_context' && s.plan) {
    return `Plan: ${words(String(s.plan))}, ${words(String(s.status))}${s.readOnly ? ', read-only' : ''}`;
  }
  const findings: string[] = s.findings ?? [];
  return findings.length > 0 ? `${label}: ${findings.map(words).join(', ')}` : `${label}: nothing wrong found`;
}

// Tells the TariOne team on WhatsApp that a question needs a person. Off unless
// SUPPORT_HANDOVER_ENABLED=true, and it only ever sends to SUPPORT_HANDOVER_PHONES, never to a customer.
// The result says whether anyone was really told: a customer must not be told "I've passed this on"
// unless `sent` is true or the reason is `already_sent`.
@Injectable()
export class SupportHandoverService {
  private readonly logger = new Logger(SupportHandoverService.name);

  constructor(
    private prisma: PrismaService,
    private whatsapp: WhatsappService,
  ) {}

  // False when nobody could be told anyway, so the customer is not promised a call.
  async schedule(turnId: string, organizationId: string, now = new Date()): Promise<boolean> {
    if (process.env.SUPPORT_HANDOVER_ENABLED !== 'true' || this.phones().length === 0) return false;
    const { count } = await this.prisma.agentTurn.updateMany({
      where: { id: turnId, organizationId, handoff: true },
      data: { handoverDueAt: new Date(now.getTime() + HANDOVER_DELAY_MS) },
    });
    return count > 0;
  }

  // Sends the held alerts whose time has come, unless the chat has moved on without needing a person.
  async sendDue(now = new Date()): Promise<void> {
    if (process.env.SUPPORT_HANDOVER_ENABLED !== 'true' || this.phones().length === 0) return;
    // Across all businesses on purpose: this is the platform's own queue.
    const due = await this.prisma.agentTurn.findMany({
      where: { handoverDueAt: { lte: now, gte: new Date(now.getTime() - GIVE_UP_AFTER_MS) }, handoverAlertedAt: null },
      select: { id: true, organizationId: true, conversationId: true, createdAt: true, helped: true },
      orderBy: { handoverDueAt: 'asc' },
      take: 20,
    });
    for (const turn of due) {
      try {
        const later = turn.conversationId
          ? await this.prisma.agentTurn.findFirst({
              where: { conversationId: turn.conversationId, organizationId: turn.organizationId, createdAt: { gt: turn.createdAt } },
              orderBy: { createdAt: 'desc' },
              select: { createdAt: true, latencyMs: true },
            })
          : null;
        // The next answer is still being written: decide once it is in.
        if (later && later.latencyMs === null && now.getTime() - later.createdAt.getTime() < HANDOVER_DELAY_MS) continue;
        // A later answer either sorted it out, or needs a person itself and carries its own alert.
        if (turn.helped === true || (later && later.latencyMs !== null)) {
          await this.prisma.agentTurn.updateMany({ where: { id: turn.id, organizationId: turn.organizationId }, data: { handoverDueAt: null } });
          continue;
        }
        await this.alert(turn.id);
      } catch (error) {
        this.logger.warn(`Held handover alert for turn ${turn.id} failed: ${(error as Error).message}`);
      }
    }
  }

  private phones(): string[] {
    return [...new Set((process.env.SUPPORT_HANDOVER_PHONES ?? '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean))];
  }

  async alert(turnId: string): Promise<HandoverResult> {
    if (process.env.SUPPORT_HANDOVER_ENABLED !== 'true') return { sent: false, reason: 'off' };
    const phones = this.phones();
    if (phones.length === 0) return { sent: false, reason: 'no_number' };

    const turn = await this.prisma.agentTurn.findUnique({
      where: { id: turnId },
      include: { organization: { select: { name: true } }, steps: { where: { kind: 'tool' }, orderBy: { seq: 'asc' } } },
    });
    if (!turn) throw new NotFoundException('Turn not found');
    const { organizationId } = turn;
    if (!turn.handoff || !organizationId) return { sent: false, reason: 'not_a_handoff' };

    const bodyValues = [
      fit(turn.organization?.name, LIMITS.business, 'Unknown business'),
      fit(await this.askedBy(turn.channel, turn.userId, organizationId), LIMITS.askedBy, 'Not known'),
      await this.question(turn, organizationId),
      fit(this.checked(turn.steps), LIMITS.checked, 'Only the help articles'),
      fit(turn.handoffReason, LIMITS.reason, 'No reason given'),
      turn.id.slice(0, 8),
    ];

    // Claimed before sending, so two calls at the same moment can't both send.
    const claim = await this.prisma.agentTurn.updateMany({
      where: { id: turn.id, organizationId, handoverAlertedAt: null },
      data: { handoverAlertedAt: new Date() },
    });
    if (claim.count === 0) return { sent: false, reason: 'already_sent' };

    let reached = 0;
    for (const toPhone of phones) {
      try {
        await this.whatsapp.sendCustomerTemplate({ organizationId, toPhone, templateName: HANDOVER_TEMPLATE, bodyValues });
        reached += 1;
      } catch (error) {
        // One bad number must not stop the others.
        this.logger.warn(`Handover alert for turn ${turn.id} failed: ${(error as Error).message}`);
      }
    }
    if (reached > 0) return { sent: true };

    // Nobody was told, so let it be tried again.
    await this.prisma.agentTurn.updateMany({ where: { id: turn.id, organizationId }, data: { handoverAlertedAt: null } });
    return { sent: false, reason: 'failed' };
  }

  // "Yes, the second one" says nothing alone, so a follow-up carries how the chat started.
  private async question(turn: { id: string; conversationId: string | null; questionRedacted: string; createdAt: Date }, organizationId: string): Promise<string> {
    const first = turn.conversationId
      ? await this.prisma.agentTurn.findFirst({
          where: { conversationId: turn.conversationId, organizationId, id: { not: turn.id }, createdAt: { lt: turn.createdAt } },
          orderBy: { createdAt: 'asc' },
          select: { questionRedacted: true },
        })
      : null;
    if (!first) return fit(turn.questionRedacted, LIMITS.question, 'Not recorded');
    const half = Math.floor((LIMITS.question - 20) / 2);
    return `${fit(turn.questionRedacted, half, 'Not recorded')} (first asked: ${fit(first.questionRedacted, half, 'not recorded')})`;
  }

  // Who to call back. In the practice chat the user is the platform admin, not someone at the business.
  private async askedBy(channel: string, userId: string | null, organizationId: string): Promise<string | null> {
    if (channel === 'draft') return 'TariOne practice chat';
    if (!userId) return null;
    const user = await this.prisma.user.findFirst({ where: { id: userId, organizationId }, select: { firstName: true, lastName: true, roles: true, phone: true } });
    if (!user) return null;
    return [`${user.firstName} ${user.lastName}`.trim(), user.roles.map(words).join(' and '), user.phone].filter(Boolean).join(', ');
  }

  private checked(steps: { name: string; error: string | null; resultSummary: unknown }[]): string {
    return steps.map((step) => describeCheck(step.name, step.error, (step.resultSummary ?? {}) as Summary)).join('. ');
  }
}
