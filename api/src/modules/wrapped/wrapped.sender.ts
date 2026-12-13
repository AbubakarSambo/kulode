import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { normalisePhone } from '../../common';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_ATTEMPTS, RETRY_MINUTES, WrappedSendService } from './wrapped.send.service';

const PER_ORG_PER_RUN = 20; // one restaurant's list can't starve the others or flood the shared sender
const PER_RUN = 100;
const STALE_HOURS = 48;

type Outcome = 'SENT' | 'SKIPPED' | 'RETRY' | 'FAILED';

interface ClaimedRow {
  id: string;
  organization_id: string;
  customer_id: string;
  send_attempts: number;
}

/**
 * Works through the queued year-in-review messages once a minute. Safe on several instances at once:
 * rows are claimed with one conditional UPDATE. Nothing is sent while WHATSAPP_WRAPPED_ENABLED is off.
 */
@Injectable()
export class WrappedSender {
  private readonly logger = new Logger(WrappedSender.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly send: WrappedSendService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run() {
    try {
      // Waited too long (messaging switched off, a long outage): dropped, not sent days late.
      await this.prisma.$executeRaw`
        UPDATE customer_wrapped SET send_status = 'SKIPPED', send_error = 'Not sent in time'
        WHERE send_status = 'PENDING' AND queued_at < (now() AT TIME ZONE 'UTC') - (${STALE_HOURS} * interval '1 hour')
      `;
      if (!this.send.sendingEnabled) return;

      const claimed = await this.claim();
      const tally = { SENT: 0, SKIPPED: 0, RETRY: 0, FAILED: 0 };
      for (const row of claimed) tally[await this.deliver(row)]++;
      if (claimed.length) {
        this.logger.log(`Year in review messages: ${claimed.length} picked up: ${tally.SENT} sent, ${tally.SKIPPED} skipped, ${tally.RETRY} will retry, ${tally.FAILED} failed`);
      }
    } catch (err) {
      this.logger.error(`Year in review message run failed: ${(err as Error).message}`);
    }
  }

  private async claim(): Promise<ClaimedRow[]> {
    const due = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM (
        SELECT id, queued_at, row_number() OVER (PARTITION BY organization_id ORDER BY queued_at) AS rn
        FROM customer_wrapped
        WHERE send_status = 'PENDING' AND next_attempt_at <= (now() AT TIME ZONE 'UTC')
      ) due
      WHERE rn <= ${PER_ORG_PER_RUN}
      ORDER BY queued_at
      LIMIT ${PER_RUN}
    `;
    if (due.length === 0) return [];
    // Re-checks "still pending and due", so a second worker racing this one gets nothing.
    return this.prisma.$queryRaw<ClaimedRow[]>`
      UPDATE customer_wrapped
      SET send_attempts = send_attempts + 1,
          next_attempt_at = (now() AT TIME ZONE 'UTC') + (${RETRY_MINUTES} * interval '1 minute')
      WHERE id = ANY(${due.map((d) => d.id)}::text[]) AND send_status = 'PENDING' AND next_attempt_at <= (now() AT TIME ZONE 'UTC')
      RETURNING id, organization_id, customer_id, send_attempts
    `;
  }

  private async skip(row: ClaimedRow, reason: string): Promise<Outcome> {
    await this.prisma.customerWrapped.update({ where: { id: row.id }, data: { sendStatus: 'SKIPPED', sendError: reason } });
    this.logger.warn(`Year in review message ${row.id} (org ${row.organization_id}) SKIPPED: ${reason}`);
    return 'SKIPPED';
  }

  private async deliver(claimed: ClaimedRow): Promise<Outcome> {
    // Everything is re-checked at send time: the owner may have switched it off, or the diner's
    // link or number may have changed since it was queued.
    const row = await this.prisma.customerWrapped.findUnique({
      where: { id: claimed.id },
      include: {
        customer: { select: { phone: true, messageConsentAt: true } },
        organization: { select: { id: true, name: true, phoneCountry: true, isTestAccount: true, wrappedEnabled: true } },
      },
    });
    if (!row) return 'SKIPPED';
    const org = row.organization;
    if (row.revokedAt) return this.skip(claimed, 'The diner\'s link was turned off');
    if (!org.wrappedEnabled) return this.skip(claimed, 'Year in review was switched off');
    // Demo and test organizations hold made-up customers whose numbers can look real: never message them.
    if (org.isTestAccount) return this.skip(claimed, 'Test or demo organization: messages are never sent');
    if (!row.customer.messageConsentAt) return this.skip(claimed, 'No message consent recorded');
    const phone = row.customer.phone ? normalisePhone(row.customer.phone, org.phoneCountry) : null;
    if (!phone || !phone.ok) return this.skip(claimed, 'No valid phone number');

    try {
      const providerMessageId = await this.send.sendLink(org, row, phone.e164);
      await this.prisma.customerWrapped.update({
        where: { id: row.id },
        data: { sendStatus: 'SENT', sentAt: new Date(), sendError: null, providerMessageId },
      });
      this.logger.log(`Year in review message ${row.id} (org ${org.id}) SENT to WhatsApp${providerMessageId ? '' : ' (mock mode: nothing was really sent)'}`);
      return 'SENT';
    } catch (err) {
      const message = (err as Error).message;
      const final = claimed.send_attempts >= MAX_ATTEMPTS;
      await this.prisma.customerWrapped.update({
        where: { id: row.id },
        data: final ? { sendStatus: 'FAILED', sendError: message } : { sendError: message },
      });
      this.logger.warn(`Year in review message ${row.id} (org ${org.id}) ${final ? 'FAILED for good' : `failed, will retry (attempt ${claimed.send_attempts} of ${MAX_ATTEMPTS})`}: ${message}`);
      return final ? 'FAILED' : 'RETRY';
    }
  }
}
