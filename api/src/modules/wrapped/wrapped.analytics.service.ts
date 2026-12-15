import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma';
import { currentYear } from './wrapped.service';
import { Funnel, SHAREABLE_CARDS, summariseFunnel, UsageRow, WrappedEventType } from './wrapped.analytics';

const USAGE_SELECT = {
  revokedAt: true,
  sendStatus: true,
  firstOpenedAt: true,
  furthestCard: true,
  finishedAt: true,
  sharedAt: true,
  replayCount: true,
  brandClickedAt: true,
  brandClickCount: true,
  cardShares: true,
} as const;

@Injectable()
export class WrappedAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One signal from a diner's page. Silent on anything unknown, turned off, or from a restaurant that
   * has switched the feature off: the page is told nothing either way, so it can't be used to probe
   * which tokens exist. All timestamps are written in UTC, like everywhere else.
   */
  async record(token: string, type: WrappedEventType, card?: number, cardKey?: string): Promise<void> {
    const n = Math.max(0, Math.floor(card ?? 0));
    switch (type) {
      case 'card':
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET
            furthest_card = GREATEST(w.furthest_card, ${n}::int),
            first_opened_at = CASE WHEN ${n}::int >= 1 THEN COALESCE(w.first_opened_at, (now() AT TIME ZONE 'UTC')) ELSE w.first_opened_at END,
            last_opened_at = CASE WHEN ${n}::int >= 1 THEN (now() AT TIME ZONE 'UTC') ELSE w.last_opened_at END,
            open_count = w.open_count + CASE WHEN ${n}::int = 1 THEN 1 ELSE 0 END
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
      case 'finish':
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET
            finished_at = COALESCE(w.finished_at, (now() AT TIME ZONE 'UTC')),
            first_opened_at = COALESCE(w.first_opened_at, (now() AT TIME ZONE 'UTC'))
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
      case 'share':
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET
            shared_at = COALESCE(w.shared_at, (now() AT TIME ZONE 'UTC')), share_count = w.share_count + 1
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
      case 'card_share':
        // A picture of one card shared: counts as a share, and is tallied against that card.
        if (!cardKey || !(SHAREABLE_CARDS as readonly string[]).includes(cardKey)) return;
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET
            shared_at = COALESCE(w.shared_at, (now() AT TIME ZONE 'UTC')), share_count = w.share_count + 1,
            card_shares = jsonb_set(w.card_shares, ARRAY[${cardKey}::text],
              to_jsonb(COALESCE((w.card_shares ->> ${cardKey})::int, 0) + 1))
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
      case 'replay':
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET replay_count = w.replay_count + 1
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
      case 'brand':
        await this.prisma.$executeRaw`
          UPDATE customer_wrapped w SET
            brand_clicked_at = COALESCE(w.brand_clicked_at, (now() AT TIME ZONE 'UTC')), brand_click_count = w.brand_click_count + 1
          WHERE w.token = ${token} AND w.revoked_at IS NULL
            AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = w.organization_id AND o.wrapped_enabled)`;
        return;
    }
  }

  /** The restaurant's own funnel: sent, opened, finished, shared, and where people leave. */
  async funnel(organizationId: string, year: number = currentYear()): Promise<{ year: number } & Funnel> {
    const rows = await this.prisma.customerWrapped.findMany({ where: { organizationId, year }, select: USAGE_SELECT });
    return { year, ...summariseFunnel(rows as UsageRow[]) };
  }

  /** Across every restaurant that has switched the feature on, for the platform admin. */
  /**
   * What diners wrote back after we sent them their Year in review: customer messages from a number we
   * sent that template to, since the send. Newest first. Platform admin only (shows the phone number).
   */
  async platformReplies(limit = 200) {
    const rows = await this.prisma.$queryRaw<
      { id: string; body: string; intent: string | null; messageType: string; receivedAt: Date; phone: string; restaurant: string }[]
    >`
      SELECT i.id, i.body, i.intent, i.message_type AS "messageType", i.created_at AS "receivedAt",
             i.from_phone AS phone, o.name AS restaurant
      FROM inbound_whatsapp_messages i
      JOIN LATERAL (
        SELECT m.organization_id FROM whatsapp_messages m
        WHERE m.template_name = 'year_in_review_v1'
          AND regexp_replace(m.to_phone, '[^0-9]', '', 'g') = regexp_replace(i.from_phone, '[^0-9]', '', 'g')
          AND m.created_at <= i.created_at
        ORDER BY m.created_at DESC LIMIT 1
      ) s ON true
      JOIN organizations o ON o.id = s.organization_id
      ORDER BY i.created_at DESC
      LIMIT ${limit}`;
    return rows;
  }

  async platformSummary(year: number = currentYear()) {
    const rows = await this.prisma.customerWrapped.findMany({
      where: { year, organization: { wrappedEnabled: true } },
      select: { organizationId: true, organization: { select: { name: true, isTestAccount: true } }, ...USAGE_SELECT },
    });
    const byOrg = new Map<string, { name: string; isTestAccount: boolean; rows: UsageRow[] }>();
    for (const r of rows) {
      const entry = byOrg.get(r.organizationId) ?? { name: r.organization.name, isTestAccount: r.organization.isTestAccount, rows: [] };
      entry.rows.push(r as UsageRow);
      byOrg.set(r.organizationId, entry);
    }
    const restaurants = [...byOrg.entries()]
      .map(([organizationId, e]) => ({ organizationId, name: e.name, isTestAccount: e.isTestAccount, ...summariseFunnel(e.rows) }))
      .sort((a, b) => b.links - a.links);
    const enabledCount = await this.prisma.organization.count({ where: { wrappedEnabled: true } });
    return { year, restaurantsEnabled: enabledCount, totals: summariseFunnel(rows as UsageRow[]), restaurants };
  }
}
