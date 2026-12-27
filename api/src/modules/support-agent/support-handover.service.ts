import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';

// Must be approved in Meta under this name (Utility, English). The approved wording is in
// docs/kb/PLAN.md; values: business, who asked, question, what was checked, why, reference.
export const HANDOVER_TEMPLATE = 'support_handover_v1';

// Meta limits a template message to 1,024 characters, wording included, so each value is capped.
const LIMITS = { business: 60, askedBy: 80, question: 290, checked: 170, reason: 130 };

export type HandoverResult = { sent: boolean; reason?: 'off' | 'no_number' | 'not_a_handoff' | 'already_sent' | 'failed' };

function fit(text: string | null | undefined, max: number, fallback: string): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return fallback; // Meta rejects an empty value
  return clean.length <= max ? clean : `${clean.slice(0, max - 3).trimEnd()}...`;
}

const words = (code: string) => code.toLowerCase().replace(/_/g, ' ');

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

  async alert(turnId: string): Promise<HandoverResult> {
    if (process.env.SUPPORT_HANDOVER_ENABLED !== 'true') return { sent: false, reason: 'off' };
    const phones = [...new Set((process.env.SUPPORT_HANDOVER_PHONES ?? '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean))];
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
    return steps
      .map((step) => {
        const name = words(step.name).replace(/^(diagnose|get) /, '');
        if (step.error) return `${name} (the check failed)`;
        const findings = (step.resultSummary as { findings?: string[] } | null)?.findings ?? [];
        return findings.length > 0 ? `${name}: ${findings.map(words).join(', ')}` : `${name}: nothing wrong found`;
      })
      .join('; ');
  }
}
