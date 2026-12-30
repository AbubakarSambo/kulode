import { ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { CurrentUserData } from '../../common/decorators/current-user.decorator';
import type { RoleName } from '../../common/permissions';
import { AnalyticsService } from '../analytics/analytics.service';
import { PrismaService } from '../prisma/prisma.service';
import { SupportAgentService } from './support-agent.service';
import { SupportHandoverService } from './support-handover.service';

// Questions one business may ask in any 24 hours. Each one costs money and may alert the team.
export const SUPPORT_CHAT_DAILY_LIMIT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const COULD_NOT_ANSWER = "Sorry, I couldn't answer that one properly.";

// All the customer gets back. Why it was handed over, what was checked and the confidence stay with us.
export type SupportChatReply = {
  turnId: string | null;
  conversationId: string | null;
  reply: string;
  // passed_on: the team really was told. pending: they will be in a few minutes, unless the chat sorts
  // it out first. not_passed_on: it needs a person but nobody could be told.
  handover: 'none' | 'pending' | 'passed_on' | 'not_passed_on';
};

// The support chat inside the app, for everyone who works at the business. Needs both
// SUPPORT_CHAT_ENABLED=true and Organization.supportChatEnabled; either one off closes it at once.
@Injectable()
export class SupportChatService {
  constructor(
    private prisma: PrismaService,
    private agent: SupportAgentService,
    private handover: SupportHandoverService,
    @Optional() private analytics?: AnalyticsService,
  ) {}

  async status(user: CurrentUserData): Promise<{ available: boolean }> {
    return { available: await this.isAvailable(user) };
  }

  async ask(user: CurrentUserData, input: { question: string; conversationId?: string }): Promise<SupportChatReply> {
    await this.assertAvailable(user);
    const used = await this.prisma.agentTurn.count({
      where: { organizationId: user.organizationId, channel: 'in_app', createdAt: { gte: new Date(Date.now() - DAY_MS) } },
    });
    if (used >= SUPPORT_CHAT_DAILY_LIMIT) {
      this.analytics?.capture(user.organizationId, 'support_chat_limit_reached', { roles: user.roles, limit: SUPPORT_CHAT_DAILY_LIMIT });
      throw new HttpException('You have reached the number of support questions for today. Please email support@tarione.com.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const startedAt = Date.now();
    const result = await this.agent.draft({
      organizationId: user.organizationId,
      userId: user.id,
      question: input.question,
      conversationId: input.conversationId,
      channel: 'in_app',
      askedByRoles: user.roles as RoleName[],
      source: 'real',
    });
    const answeredInMs = Date.now() - startedAt;
    const handover = !result.handoff ? 'none' : result.urgent ? await this.passOn(result.turnId) : await this.passOnLater(result.turnId, user.organizationId);
    // Never the question or the answer: those stay in our own database, redacted.
    this.analytics?.capture(user.organizationId, 'support_chat_answered', {
      roles: user.roles,
      needs_person: result.handoff,
      handover,
      reply_shown: result.safeToSend,
      confidence: result.confidence,
      tools_used: result.toolsUsed,
      follow_up: !!input.conversationId,
      latency_ms: answeredInMs,
    });
    return {
      turnId: result.turnId,
      conversationId: result.conversationId ?? null,
      reply: result.safeToSend ? result.reply : COULD_NOT_ANSWER,
      handover,
    };
  }

  // Only the person who asked can say whether it helped. "No" passes the question to the team.
  async feedback(user: CurrentUserData, turnId: string, helped: boolean): Promise<{ handover: SupportChatReply['handover'] }> {
    await this.assertAvailable(user);
    const mine = { id: turnId, organizationId: user.organizationId, userId: user.id, channel: 'in_app' };
    const { count } = await this.prisma.agentTurn.updateMany({ where: mine, data: { helped } });
    if (count === 0) throw new NotFoundException('Question not found');
    this.analytics?.capture(user.organizationId, 'support_chat_feedback', { roles: user.roles, helped });
    if (helped) return { handover: 'none' };
    // Keeps the agent's own reason when it had already handed this one over.
    await this.prisma.agentTurn.updateMany({ where: { ...mine, handoff: false }, data: { handoff: true, handoffReason: 'The customer said the answer did not help' } });
    return { handover: await this.passOn(turnId) };
  }

  private async passOn(turnId: string | null): Promise<'passed_on' | 'not_passed_on'> {
    if (!turnId) return 'not_passed_on';
    try {
      const { sent, reason } = await this.handover.alert(turnId);
      return sent || reason === 'already_sent' ? 'passed_on' : 'not_passed_on';
    } catch {
      return 'not_passed_on';
    }
  }

  private async passOnLater(turnId: string | null, organizationId: string): Promise<SupportChatReply['handover']> {
    if (!turnId) return 'not_passed_on';
    try {
      return (await this.handover.schedule(turnId, organizationId)) ? 'pending' : 'not_passed_on';
    } catch {
      return this.passOn(turnId);
    }
  }

  private async assertAvailable(user: CurrentUserData): Promise<void> {
    if (!(await this.isAvailable(user))) throw new ForbiddenException('Support chat is not available for this business');
  }

  private async isAvailable(user: CurrentUserData): Promise<boolean> {
    if (process.env.SUPPORT_CHAT_ENABLED !== 'true' || process.env.SUPPORT_AGENT_ENABLED !== 'true') return false;
    // The business's own people only, not us viewing or setting it up.
    if (user.impersonationSessionId || user.viaSetupAccess) return false;
    const org = await this.prisma.organization.findUnique({ where: { id: user.organizationId }, select: { supportChatEnabled: true } });
    return org?.supportChatEnabled === true;
  }
}
