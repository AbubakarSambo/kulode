import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { describeCheck } from './support-handover.service';

export const CHATS_PER_PAGE = 20;
export type ChatFilter = 'all' | 'needs_person' | 'not_helped' | 'not_reviewed';

const FILTERS: Record<ChatFilter, Prisma.AgentTurnWhereInput> = {
  all: {},
  needs_person: { handoff: true },
  not_helped: { helped: false },
  not_reviewed: { verdict: null },
};

// For the platform admin only: the in-app support chats of every business, newest first. A chat is
// listed when any question in it matches, and is always returned whole. Read-only.
@Injectable()
export class SupportInboxService {
  constructor(private prisma: PrismaService) {}

  async list(input: { filter?: ChatFilter; search?: string; page?: number }) {
    const page = input.page ?? 1;
    const search = input.search?.trim();
    const groups = await this.prisma.agentTurn.groupBy({
      by: ['conversationId'],
      where: {
        channel: 'in_app',
        conversationId: { not: null },
        ...FILTERS[input.filter ?? 'all'],
        // The WhatsApp alert's reference is the start of the turn's id.
        ...(search && {
          OR: [{ organization: { is: { name: { contains: search, mode: 'insensitive' as const } } } }, { id: { startsWith: search.toLowerCase() } }],
        }),
      },
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: 'desc' } },
      skip: (page - 1) * CHATS_PER_PAGE,
      take: CHATS_PER_PAGE + 1,
    });
    const ids = groups.slice(0, CHATS_PER_PAGE).map((g) => g.conversationId!);
    if (ids.length === 0) return { chats: [], hasMore: false };

    const turns = await this.prisma.agentTurn.findMany({
      where: { channel: 'in_app', conversationId: { in: ids } },
      orderBy: { createdAt: 'asc' },
      include: { organization: { select: { name: true } }, steps: { where: { kind: 'tool' }, orderBy: { seq: 'asc' } } },
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(turns.flatMap((t) => t.userId ?? []))] } },
      select: { id: true, organizationId: true, firstName: true, lastName: true, phone: true, roles: true },
    });

    const chats = ids.map((conversationId) => {
      const own = turns.filter((t) => t.conversationId === conversationId);
      const user = users.find((u) => u.id === own[0].userId);
      return {
        conversationId,
        organizationId: own[0].organizationId,
        business: own[0].organization?.name ?? 'Unknown business',
        askedBy: user ? { name: `${user.firstName} ${user.lastName}`.trim(), phone: user.phone, roles: user.roles } : null,
        turns: own.map((t) => ({
          id: t.id,
          reference: t.id.slice(0, 8),
          createdAt: t.createdAt,
          question: t.questionRedacted,
          answer: t.answerRedacted,
          withheld: t.withheld,
          handoff: t.handoff,
          handoffReason: t.handoffReason,
          alertedAt: t.handoverAlertedAt,
          helped: t.helped,
          verdict: t.verdict,
          checks: t.steps.map((s) => describeCheck(s.name, s.error, (s.resultSummary ?? {}) as Record<string, any>)),
        })),
      };
    });
    return { chats, hasMore: groups.length > CHATS_PER_PAGE };
  }
}
