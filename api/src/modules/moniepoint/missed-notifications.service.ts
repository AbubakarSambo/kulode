import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSecret } from '../../common';
import { SHIFT_HOURS_SELECT, shiftHoursOf, shiftStartFor } from '../../common/shift-hours';
import { addDaysToDate } from '../../common/zoned-date';
import { bareReference } from '../reconciliation/matching';
import { deliveries, deliveryOf, readEvent, redact } from './missed-notifications';

const MAX_DAYS = 8;
const PAGE_SIZE = 100;
const MAX_PAGES = 60;
const MAX_LISTED = 300;

interface Subscription {
  id: string;
  endpointUrl?: string;
  status?: string;
}
interface Page<T> {
  content?: T[] | null;
  last?: boolean | null;
}

/** Compares Moniepoint's webhook log with what was actually recorded here. Reads only. */
@Injectable()
export class MissedNotificationsService {
  private readonly logger = new Logger(MissedNotificationsService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
  ) {}

  private async get<T>(path: string, apiKey: string, businessId: string): Promise<T> {
    const base = this.config.get<string>('moniepoint.posApiBaseUrl') || 'https://api.pos.moniepoint.com';
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        headers: { Authorization: `Bearer ${apiKey}`, 'MP-POS-BUSINESS-ID': businessId },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      this.logger.error(`GET ${path} failed`, error);
      throw new BadRequestException("Moniepoint didn't answer. Try again shortly.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      this.logger.error(`GET ${path}: status=${response.status} message="${data?.message}"`);
      throw new BadRequestException(`Moniepoint refused the request: ${data?.message || response.status}`);
    }
    return data as T;
  }

  async check(organizationId: string, from: string, to: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { ...SHIFT_HOURS_SELECT, moniepointClientSecretEncrypted: true, moniepointBusinessId: true },
    });
    if (!org?.moniepointClientSecretEncrypted || !org.moniepointBusinessId) {
      throw new BadRequestException('Connect Moniepoint first.');
    }
    if (to < from || addDaysToDate(from, MAX_DAYS) <= to) {
      throw new BadRequestException(`Pick up to ${MAX_DAYS} days, with the first date before the last.`);
    }
    const apiKey = decryptSecret(org.moniepointClientSecretEncrypted, this.config.get<string>('moniepoint.encryptionKey') || '');
    const businessId = org.moniepointBusinessId;

    const subscriptions =
      (await this.get<Page<Subscription>>('/v1/webhook-subscriptions?size=50', apiKey, businessId)).content ?? [];

    const events: unknown[] = [];
    let truncated = false;
    for (const subscription of subscriptions) {
      for (let page = 0; ; page++) {
        if (page === MAX_PAGES) {
          truncated = true;
          break;
        }
        // A day either side: their dates may not be Lagos dates
        const query = new URLSearchParams({
          subscriptionId: subscription.id,
          from: addDaysToDate(from, -1),
          to: addDaysToDate(to, 2),
          page: String(page),
          size: String(PAGE_SIZE),
        });
        const result = await this.get<Page<unknown>>(`/v1/webhook-subscription-events?${query}`, apiKey, businessId);
        const content = result.content ?? [];
        events.push(...content);
        if (result.last === true || content.length < PAGE_SIZE) break;
      }
    }
    const log = deliveries(events);

    // What the uploaded statements say arrived through a terminal in this period
    const shift = shiftHoursOf(org);
    const lines = await this.prisma.moniepointStatementLine.findMany({
      where: {
        organizationId,
        at: { gte: shiftStartFor(from, shift), lt: shiftStartFor(addDaysToDate(to, 1), shift) },
        credit: { gt: 0 },
        terminalId: { not: null },
      },
      select: { at: true, amount: true, terminalId: true, reference: true },
      orderBy: { at: 'asc' },
    });

    const references = [...new Set([...lines.map((l) => bareReference(l.reference)), ...log.byReference.keys()])];
    const [payments, queued, claims] = await Promise.all([
      this.prisma.payment.findMany({
        where: { organizationId, moniepointReference: { in: references } },
        select: { moniepointReference: true },
      }),
      this.prisma.moniepointUnreconciledTransfer.findMany({
        where: { organizationId, transactionReference: { in: references } },
        select: { transactionReference: true },
      }),
      this.prisma.moniepointReferenceClaim.findMany({
        where: { organizationId, reference: { in: references } },
        select: { reference: true },
      }),
    ]);
    const recorded = new Set([
      ...payments.map((p) => p.moniepointReference),
      ...queued.map((q) => q.transactionReference),
      ...claims.map((c) => c.reference),
    ]);

    const missing = lines
      .filter((l) => !recorded.has(bareReference(l.reference)))
      .map((l) => ({
        at: l.at,
        amount: Number(l.amount),
        terminalId: l.terminalId,
        reference: bareReference(l.reference),
        delivery: deliveryOf(bareReference(l.reference), log, truncated),
      }));
    // In their log but not here. Covers days with no statement uploaded.
    const inStatement = new Set(lines.map((l) => bareReference(l.reference)));
    const unrecordedEvents = [...log.byReference]
      .filter(([reference]) => !recorded.has(reference) && !inStatement.has(reference))
      .map(([reference, delivery]) => ({ reference, delivery: delivery ?? ('UNKNOWN' as const) }));

    return {
      subscriptions: subscriptions.map((s) => ({ endpointUrl: s.endpointUrl ?? null, status: s.status ?? null })),
      eventsRead: events.length,
      eventsUnderstood: events.filter((e) => readEvent(e).reference).length,
      truncated,
      statementReceipts: lines.length,
      missingCount: missing.length,
      missing: missing.slice(0, MAX_LISTED),
      unrecordedEventCount: unrecordedEvents.length,
      unrecordedEvents: unrecordedEvents.slice(0, MAX_LISTED),
      sample: events.length ? redact(events[0]) : null,
    };
  }
}
