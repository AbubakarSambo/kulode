import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** What each kind of message we send is about, by template name. The versions (_v1, _v3) vary. */
const TOPIC_PATTERNS = {
  loyalty: '^loyalty_',
  year_in_review: '^year_in_review',
  reports: '^(shift_report|daily_sales|collections_weekly)',
  invoices: '^(payment_reminder|payment_receipt|pre_due|due|overdue)',
  online_orders: '^online_order',
  support: '^support_handover',
} as const;

export type ReplyTopic = keyof typeof TOPIC_PATTERNS | 'other' | 'none';

/** The topics the list can be narrowed to. */
export const REPLY_TOPIC_FILTERS = [...(Object.keys(TOPIC_PATTERNS) as (keyof typeof TOPIC_PATTERNS)[]), 'none'] as const;
export type ReplyTopicFilter = (typeof REPLY_TOPIC_FILTERS)[number];

export const REPLIES_PAGE_SIZE = 50;

export function topicOf(templateName: string | null): ReplyTopic {
  if (!templateName) return 'none';
  for (const [topic, pattern] of Object.entries(TOPIC_PATTERNS)) {
    if (new RegExp(pattern).test(templateName)) return topic as ReplyTopic;
  }
  return 'other';
}

interface ReplyRow {
  id: string;
  body: string;
  messageType: string;
  intent: string | null;
  receivedAt: Date;
  phone: string;
  templateName: string | null;
  sentAt: Date | null;
  exact: boolean | null;
  organizationId: string | null;
  business: string | null;
  isTestAccount: boolean | null;
}

@Injectable()
export class WhatsappRepliesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Every message people sent to our WhatsApp number, newest first, with what they were most likely
   * answering: the message they replied to when WhatsApp told us which (`exact`), else the last one we
   * sent that number beforehand. Platform admin only: it shows phone numbers across businesses.
   */
  async list(params: { topic?: ReplyTopicFilter; search?: string; page?: number }) {
    const page = Math.max(1, params.page ?? 1);
    const where: Prisma.Sql[] = [Prisma.sql`TRUE`];

    if (params.topic === 'none') where.push(Prisma.sql`s.template_name IS NULL`);
    else if (params.topic) where.push(Prisma.sql`s.template_name ~ ${TOPIC_PATTERNS[params.topic]}`);

    const search = params.search?.trim();
    if (search) {
      const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
      const matches = [Prisma.sql`i.body ILIKE ${like}`, Prisma.sql`o.name ILIKE ${like}`];
      // Numbers are stored as 234..., so a local 080... is searched without its leading zero.
      const digits = /^[\d\s+()-]+$/.test(search) ? search.replace(/\D/g, '').replace(/^0+/, '') : '';
      if (digits) matches.push(Prisma.sql`i.from_phone LIKE ${`%${digits}%`}`);
      where.push(Prisma.sql`(${Prisma.join(matches, ' OR ')})`);
    }

    // One row more than the page, to know whether there is another page.
    const rows = await this.prisma.$queryRaw<ReplyRow[]>`
      SELECT i.id, i.body, i.message_type AS "messageType", i.intent, i.created_at AS "receivedAt", i.from_phone AS phone,
             s.template_name AS "templateName", s.created_at AS "sentAt", s.exact,
             o.id AS "organizationId", o.name AS business, o.is_test_account AS "isTestAccount"
      FROM inbound_whatsapp_messages i
      LEFT JOIN LATERAL (
        SELECT c.* FROM (
          (SELECT m.template_name, m.created_at, m.organization_id, TRUE AS exact
           FROM whatsapp_messages m
           WHERE m.provider_message_id = i.reply_to_provider_message_id)
          UNION ALL
          (SELECT m.template_name, m.created_at, m.organization_id, FALSE AS exact
           FROM whatsapp_messages m
           WHERE m.to_phone = i.from_phone AND m.created_at <= i.created_at AND m.status <> 'FAILED'
             AND (i.organization_id IS NULL OR m.organization_id = i.organization_id)
           ORDER BY m.created_at DESC LIMIT 1)
        ) c
        ORDER BY c.exact DESC LIMIT 1
      ) s ON TRUE
      LEFT JOIN organizations o ON o.id = COALESCE(s.organization_id, i.organization_id)
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY i.created_at DESC, i.id
      LIMIT ${REPLIES_PAGE_SIZE + 1} OFFSET ${(page - 1) * REPLIES_PAGE_SIZE}`;

    return {
      replies: rows.slice(0, REPLIES_PAGE_SIZE).map(({ templateName, sentAt, exact, isTestAccount, ...row }) => ({
        ...row,
        isTestAccount: isTestAccount ?? false,
        topic: topicOf(templateName),
        sentAt,
        exact: exact ?? false,
      })),
      hasMore: rows.length > REPLIES_PAGE_SIZE,
    };
  }
}
