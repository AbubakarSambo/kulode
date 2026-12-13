import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { normalisePhone } from '../../common';
import { PrismaService } from '../prisma';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { currentYear } from './wrapped.service';
import { classifyForSend, SEND_BLOCKED_REASON, SendClass, wrappedMessageValues, wrappedUrl } from './wrapped.messages';
import type { WrappedData } from './wrapped.compute';

export const MAX_ATTEMPTS = 3;
export const RETRY_MINUTES = 10;

interface OrgFacts {
  id: string;
  name: string;
  phoneCountry: string;
  isTestAccount: boolean;
  wrappedEnabled: boolean;
  ownerWhatsappPhone: string | null;
}

/**
 * Sending each regular their link on WhatsApp. Nothing here runs by itself: the owner presses Send
 * (to everyone, or to one diner), a diner must have agreed to be messaged and have a usable number,
 * demo/test businesses are never messaged, and the whole thing stays off until the WhatsApp template
 * is approved and WHATSAPP_WRAPPED_ENABLED is set.
 */
@Injectable()
export class WrappedSendService {
  private readonly logger = new Logger(WrappedSendService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsappService,
    private readonly config: ConfigService,
  ) {}

  get sendingEnabled(): boolean {
    return this.config.get<boolean>('whatsapp.wrappedMessagesEnabled') === true;
  }

  private get templateName(): string {
    return this.config.get<string>('whatsapp.wrappedTemplateName') || 'year_in_review_v1';
  }

  private get frontendBase(): string {
    return this.config.get<string>('resend.frontendUrl') || 'http://localhost:5173';
  }

  private async loadOrg(organizationId: string): Promise<OrgFacts> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, name: true, phoneCountry: true, isTestAccount: true, wrappedEnabled: true, ownerWhatsappPhone: true, posMode: true },
    });
    if (!org) throw new NotFoundException('Organization not found');
    if (org.posMode !== 'RESTAURANT') throw new BadRequestException('Year in review is for restaurants');
    return org;
  }

  private assertCanMessage(org: OrgFacts, { allowTestAccount }: { allowTestAccount: boolean }) {
    if (!org.wrappedEnabled) throw new BadRequestException('Switch on Year in review first');
    if (!this.sendingEnabled) throw new BadRequestException("Sending on WhatsApp isn't switched on yet");
    if (org.isTestAccount && !allowTestAccount) {
      throw new BadRequestException('Demo and test businesses never message customers. Use "Send a test to me" instead.');
    }
  }

  private async rows(organizationId: string, year: number, org: OrgFacts) {
    const rows = await this.prisma.customerWrapped.findMany({
      where: { organizationId, year },
      include: { customer: { select: { id: true, name: true, phone: true, messageConsentAt: true } } },
    });
    return rows.map((row) => {
      const phone = row.customer.phone ? normalisePhone(row.customer.phone, org.phoneCountry) : null;
      const e164 = phone && phone.ok ? phone.e164 : null;
      const cls = classifyForSend({
        revokedAt: row.revokedAt,
        sendStatus: row.sendStatus,
        hasConsent: row.customer.messageConsentAt !== null,
        hasPhone: e164 !== null,
      });
      return { row, e164, cls };
    });
  }

  /** What "Send to all" would do right now, so the owner approves a number, not a guess. */
  async preview(organizationId: string, year: number = currentYear()) {
    const org = await this.loadOrg(organizationId);
    const counts: Record<SendClass, number> = { READY: 0, QUEUED: 0, ALREADY_SENT: 0, NO_PHONE: 0, NO_CONSENT: 0, REVOKED: 0 };
    for (const { cls } of await this.rows(organizationId, year, org)) counts[cls]++;
    return {
      year,
      sendingEnabled: this.sendingEnabled,
      testAccount: org.isTestAccount,
      ready: counts.READY,
      queued: counts.QUEUED,
      alreadySent: counts.ALREADY_SENT,
      noPhone: counts.NO_PHONE,
      noConsent: counts.NO_CONSENT,
      revoked: counts.REVOKED,
    };
  }

  /** Queues everyone who is ready. The sender then works through them a few at a time. */
  async queueAll(organizationId: string, year: number = currentYear()) {
    const org = await this.loadOrg(organizationId);
    this.assertCanMessage(org, { allowTestAccount: false });
    const ready = (await this.rows(organizationId, year, org)).filter((r) => r.cls === 'READY');
    if (ready.length === 0) return { year, queued: 0 };
    const now = new Date();
    await this.prisma.customerWrapped.updateMany({
      where: { id: { in: ready.map((r) => r.row.id) }, organizationId },
      data: { sendStatus: 'PENDING', queuedAt: now, nextAttemptAt: now, sendAttempts: 0, sendError: null },
    });
    this.logger.log(`Year in review ${year}: queued ${ready.length} messages for ${organizationId}`);
    return { year, queued: ready.length };
  }

  /** Sends one diner their link now (also used to send again). */
  async sendOne(organizationId: string, customerId: string, year: number = currentYear()) {
    const org = await this.loadOrg(organizationId);
    this.assertCanMessage(org, { allowTestAccount: false });
    const found = (await this.rows(organizationId, year, org)).find((r) => r.row.customerId === customerId);
    if (!found) throw new NotFoundException('No review for that customer');
    if (found.cls !== 'READY' && found.cls !== 'ALREADY_SENT') throw new BadRequestException(SEND_BLOCKED_REASON[found.cls]);

    try {
      const providerMessageId = await this.sendLink(org, found.row, found.e164!);
      await this.prisma.customerWrapped.update({
        where: { id: found.row.id },
        data: { sendStatus: 'SENT', sentAt: new Date(), sendError: null, providerMessageId },
      });
      return { customerId, status: 'SENT' as const };
    } catch (err) {
      const message = (err as Error).message;
      await this.prisma.customerWrapped.update({ where: { id: found.row.id }, data: { sendStatus: 'FAILED', sendError: message } });
      throw new BadRequestException(`WhatsApp did not accept it: ${message}`);
    }
  }

  /**
   * Sends a diner's link to a number the owner types, to see exactly what a customer would get.
   * A real restaurant may only use its own numbers (the user's, or the owner WhatsApp number in
   * settings), so this can't be used to message strangers from Tarione's WhatsApp. A demo/test
   * business may use any number, since its customers are made up and it never messages them.
   * Never recorded against the diner.
   */
  async sendTest(organizationId: string, userId: string, customerId: string, phone: string, year: number = currentYear()) {
    const org = await this.loadOrg(organizationId);
    this.assertCanMessage(org, { allowTestAccount: true });

    const target = normalisePhone(phone, org.phoneCountry);
    if (!target.ok) throw new BadRequestException('That does not look like a valid phone number');

    if (!org.isTestAccount) {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
      // The owner WhatsApp setting can list several numbers separated by commas (the end-of-day
      // summary goes to each), so every one of them counts, not the text as a whole.
      const ownerNumbers = (org.ownerWhatsappPhone ?? '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
      const own = [user?.phone, ...ownerNumbers]
        .map((p) => (p ? normalisePhone(p, org.phoneCountry) : null))
        .filter((p): p is Extract<typeof p, { ok: true }> => !!p && p.ok)
        .map((p) => p.e164);
      if (!own.includes(target.e164)) {
        throw new ForbiddenException('A test can only go to your own number: the one on your profile or the owner WhatsApp number in settings');
      }
    }

    const row = await this.prisma.customerWrapped.findUnique({
      where: { organizationId_customerId_year: { organizationId, customerId, year } },
    });
    if (!row) throw new NotFoundException('No review for that customer');
    try {
      await this.sendLink(org, row, target.e164);
    } catch (err) {
      throw new BadRequestException(`WhatsApp did not accept it: ${(err as Error).message}`);
    }
    return { customerId, sentTo: 'you' as const };
  }

  /** The single place a link message is built and handed to WhatsApp. */
  async sendLink(org: Pick<OrgFacts, 'id' | 'name'>, row: { organizationId: string; token: string; data: unknown }, toE164: string) {
    const data = row.data as WrappedData;
    const { providerMessageId } = await this.whatsapp.sendCustomerTemplate({
      organizationId: org.id,
      toPhone: toE164,
      templateName: this.templateName,
      bodyValues: wrappedMessageValues(data.firstName, data.year, org.name, wrappedUrl(this.frontendBase, row.token)),
    });
    return providerMessageId;
  }
}
