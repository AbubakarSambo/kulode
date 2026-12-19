import {
  Injectable,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderStatus, Prisma } from '@prisma/client';
import { createHmac } from 'crypto';
import { creditOrderSpendSafe } from '../loyalty/loyalty.earn';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { InventoryService } from '../inventory/inventory.service';
import { WalletService } from '../wallet/wallet.service';
import { encryptSecret, decryptSecret, resolvePayment } from '../../common';
import { SetupMoniepointDto } from './dto';
import { saveSender, syncSenderCustomer } from './moniepoint-senders';
import { LATE_WEBHOOK_LINK_WINDOW_MS, NOT_HAND_RECORDED_METHODS, moniepointMethodToCorrectTo } from './hand-payment-link';

// Confirmed from Moniepoint's "Webhooks" developer docs. Purchases specifically — see
// Push Payment Request API Reference for the PURCHASE transactionType this mirrors.
const WEBHOOK_EVENT_TYPE = 'V1_POS_PURCHASE_TRANSACTION';

// We were previously only subscribing to WEBHOOK_EVENT_TYPE above, so attemptAmountReconciliation
// below could never fire for a transfer: Moniepoint was never asked to send transfer events in the
// first place, not a delivery failure on their end.
//
// CONFIRMED against real deliveries (2026-10-06): a customer transferring directly into a
// merchant's Moniepoint account comes through as eventType V1_POS_TRANSFER_TRANSACTION (NOT the
// unprefixed V1_TRANSFER_TRANSACTION, despite that name looking like the obvious match) — payload
// has transactionType: "POS_TRANSFER", transactionStatus: "APPROVED", and a `metaData` JSON string
// with customerName/customerAccountNumber/customerBank/narration (richer than attemptAmountReconciliation
// currently uses — worth matching on narration before falling back to amount, see its own comment).
// V1_TRANSFER_TRANSACTION is kept subscribed too since it's harmless (processIncomingWebhook
// no-ops gracefully on a shape it doesn't recognize) and its actual real-world trigger is still
// unconfirmed.
const TRANSFER_WEBHOOK_EVENT_TYPES = ['V1_TRANSFER_TRANSACTION', 'V1_POS_TRANSFER_TRANSACTION'];

const STALE_CLAIM_MS = 2 * 60 * 1000;

// Mirrors OrdersService's PAYABLE_STATUSES — an order can still be auto-reconciled while
// OPEN/IN_KITCHEN/READY, or once a waiter has handed it to a cashier via markAwaitingPayment
// (CLOSED_UNPAID).
const PAYABLE_STATUSES: OrderStatus[] = [
  OrderStatus.OPEN,
  OrderStatus.IN_KITCHEN,
  OrderStatus.READY,
  OrderStatus.CLOSED_UNPAID,
];

// Both transfers and card swipes reconcile purely by amount — neither carries a merchantReference
// we control, since there's no push step anymore. A small tolerance absorbs bank-fee-sized
// discrepancies (e.g. the sender's bank shaving a few naira off a transfer); it deliberately does
// NOT widen to "closest match" — that would auto-confirm against a completely unrelated
// transaction just because it's the nearest in value, which risks marking the wrong order paid.
// Uniqueness within this band is still required; 2+ orders within tolerance falls back to manual
// reconciliation.
const AMOUNT_MATCH_TOLERANCE_KOBO = 5000; // ₦50

// A Moniepoint payment this close below the balance still settles the order, the shortfall written
// off. Same width as the match band: once a payment has been matched to an order (by the webhook,
// or by a person applying it from the queue), the order should close, not sit there owing ₦2.50
// for someone to top up by hand under another payment type. Cash/card at the till keep ₦1.
const MONIEPOINT_WRITEOFF_TOLERANCE = 50; // ₦50

// How far back Close & Pay looks for an unmatched Moniepoint payment to offer for an order.
const SUGGESTION_WINDOW_MS = 12 * 60 * 60 * 1000;

// How long before its real expiry we treat a cached OAuth token as stale, so we never fire a
// request with a token that expires mid-flight.
const TOKEN_REFRESH_BUFFER_MS = 60_000;

interface MoniepointAuthResponse {
  accessToken: string;
  expiresIn: number;
}

function parseSenderMetadata(metaData: unknown): Prisma.InputJsonValue | undefined {
  if (typeof metaData !== 'string') return undefined;
  try {
    return JSON.parse(metaData);
  } catch {
    return { raw: metaData };
  }
}

@Injectable()
export class MoniepointService {
  private readonly logger = new Logger(MoniepointService.name);
  private readonly baseUrl: string;
  private readonly posApiBaseUrl: string;
  private readonly encryptionKey: string;

  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
    private inventoryService: InventoryService,
    private walletService: WalletService,
    @Optional() private analytics?: AnalyticsService,
  ) {
    this.baseUrl = this.configService.get<string>('moniepoint.baseUrl') || 'https://channel.moniepoint.com';
    this.posApiBaseUrl = this.configService.get<string>('moniepoint.posApiBaseUrl') || 'https://api.pos.moniepoint.com';
    this.encryptionKey = this.configService.get<string>('moniepoint.encryptionKey') || '';
  }

  private async makeRequest<T>(endpoint: string, body: unknown, accessToken?: string, method: 'GET' | 'POST' = 'POST', baseUrlOverride?: string): Promise<T> {
    const url = `${baseUrlOverride ?? this.baseUrl}${endpoint}`;
    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
        },
        ...(method === 'POST' && { body: JSON.stringify(body) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        // GlobalExceptionFilter only logs unhandled errors, not thrown HttpExceptions like this
        // one — without logging it here ourselves, a failed Moniepoint call (bad clientSecret,
        // invalid terminalSerial, businessId not found, ...) leaves zero server-side trace.
        this.logger.error(`Moniepoint API error on ${endpoint}: status=${response.status} message="${data?.message}" body=${JSON.stringify(data)}`);
        throw new BadRequestException(data?.message || `Moniepoint API error (${response.status})`);
      }
      return data as T;
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(`Moniepoint API request to ${endpoint} failed`, error);
      throw new InternalServerErrorException('Failed to communicate with Moniepoint');
    }
  }

  /**
   * Restaurant self-onboarding: they enable ERP integration on their own Moniepoint business
   * console and generate a clientId/clientSecret scoped to their business — none of this comes
   * from Tarione. Overwrites any previous credentials and drops the cached token, since it was
   * minted for the old clientId/clientSecret pair.
   */
  async setupCredentials(organizationId: string, dto: SetupMoniepointDto) {
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    // Don't trust the businessId the client sends back: check it against what this key can
    // actually access. Otherwise a typo or tampered request would route another business's
    // webhooks to this org.
    const businesses = await this.introspectBusinesses(dto.clientSecret);
    const business = businesses.find((b) => b.id === dto.businessId);
    if (!business) {
      throw new BadRequestException('That business is not linked to this API key. Pick one of the businesses listed for it.');
    }

    // Webhooks are routed to an org by businessId (processIncomingWebhook uses findFirst), so two
    // orgs sharing one business would make deliveries go to whichever row Postgres returns first.
    const conflict = await this.prisma.organization.findFirst({
      where: { moniepointBusinessId: business.id, id: { not: organizationId } },
      select: { id: true },
    });
    if (conflict) {
      throw new BadRequestException(`${business.businessName} is already connected to another Tarione organization.`);
    }

    // The existing webhook subscription (and the secret that goes with it) was made for the old
    // business. Clear both so the settings page asks for a fresh subscription.
    const businessChanged = organization.moniepointBusinessId !== business.id;

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        moniepointClientId: dto.clientId,
        moniepointClientSecretEncrypted: encryptSecret(dto.clientSecret, this.encryptionKey),
        moniepointBusinessId: business.id,
        moniepointBusinessName: business.businessName,
        moniepointAccessToken: null,
        moniepointAccessTokenExpiresAt: null,
        ...(businessChanged && {
          moniepointWebhookSubscriptionId: null,
          moniepointWebhookSecretEncrypted: null,
        }),
      },
    });

    return { success: true, businessId: business.id, businessName: business.businessName, businessChanged };
  }

  /**
   * Lists the businesses an API key can access, via GET /v1/introspect on posApiBaseUrl. Used by
   * the setup flow so the restaurant picks their business from a list instead of typing an id.
   * Throws a readable error on failure. The usual cause is a key copied from the wrong Moniepoint
   * screen (see docs/moniepoint-onboarding.md): the real key starts with mptp_.
   */
  async introspectBusinesses(apiKey: string): Promise<{ id: string; businessName: string }[]> {
    let result: { businesses?: { id: number | string; businessName: string }[] };
    try {
      result = await this.makeRequest<{ businesses?: { id: number | string; businessName: string }[] }>(
        '/v1/introspect',
        undefined,
        apiKey,
        'GET',
        this.posApiBaseUrl,
      );
    } catch (error) {
      // makeRequest throws BadRequest for a non-2xx from Moniepoint and InternalServerError when
      // the request didn't complete. Only the first one means the key itself is bad.
      if (!(error instanceof BadRequestException)) {
        throw error;
      }
      const reason = error.message;
      const hint = apiKey.startsWith('mptp_')
        ? ''
        : ' The API key should start with "mptp_". Create one under POS APPS Developer → API Keys in your Moniepoint dashboard.';
      throw new BadRequestException(`Moniepoint rejected this API key (${reason}).${hint}`);
    }

    const businesses = (result?.businesses ?? []).map((b) => ({ id: String(b.id), businessName: b.businessName }));
    if (businesses.length === 0) {
      throw new BadRequestException('This API key is valid but has no Moniepoint businesses linked to it.');
    }
    return businesses;
  }

  async getStatus(organizationId: string) {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        moniepointClientId: true,
        moniepointBusinessId: true,
        moniepointBusinessName: true,
        moniepointWebhookSubscriptionId: true,
        moniepointWebhookSecretEncrypted: true,
      },
    });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    return {
      isSetup: !!organization.moniepointClientId,
      businessId: organization.moniepointBusinessId,
      businessName: organization.moniepointBusinessName,
      isWebhookSubscribed: !!organization.moniepointWebhookSubscriptionId,
      hasWebhookSecret: !!organization.moniepointWebhookSecretEncrypted,
    };
  }

  async disconnect(organizationId: string) {
    await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        moniepointClientId: null,
        moniepointClientSecretEncrypted: null,
        moniepointAccessToken: null,
        moniepointAccessTokenExpiresAt: null,
        moniepointBusinessId: null,
        moniepointBusinessName: null,
        moniepointWebhookSecretEncrypted: null,
        moniepointWebhookSubscriptionId: null,
      },
    });

    return { success: true };
  }

  /**
   * One-time (per org) call to tell Moniepoint where to POST transaction completion events.
   * Must be re-run if the org's public API base URL ever changes. The response does NOT include
   * a webhook secret — Moniepoint only shows that once, in the subscription's menu in their
   * dashboard, so it has to be entered separately via setWebhookSecret.
   */
  async subscribeToWebhook(organizationId: string) {
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    if (!organization.moniepointClientId || !organization.moniepointClientSecretEncrypted) {
      throw new BadRequestException('Moniepoint POS is not set up for this organization');
    }

    const webhookBaseUrl = this.configService.get<string>('moniepoint.webhookBaseUrl');
    if (!webhookBaseUrl) {
      throw new InternalServerErrorException('MONIEPOINT_WEBHOOK_BASE_URL is not configured for this environment');
    }

    // api.pos.moniepoint.com (introspect, webhook-subscriptions, transactions) takes the raw
    // clientSecret directly as the Bearer value — Moniepoint's own app literally labels it "Your
    // API Key" on the credentials-generated screen, and this host's error for the OAuth access
    // token from channel.moniepoint.com's /v1/auth was "Invalid key provided.". No token exchange
    // for this host; getAccessToken()/the channel host's /v1/auth is a separate, apparently
    // legacy flow that may only apply there (kept around, unused by these two calls, in case
    // that turns out wrong).
    const apiKey = decryptSecret(organization.moniepointClientSecretEncrypted, this.encryptionKey);

    let businessId = organization.moniepointBusinessId ?? undefined;
    if (!businessId) {
      businessId = (await this.fetchBusinessIdFromIntrospect(apiKey)) ?? undefined;
      if (businessId) {
        this.logger.log(`Detected businessId ${businessId} from GET /v1/introspect for org ${organizationId}`);
        await this.prisma.organization.update({ where: { id: organizationId }, data: { moniepointBusinessId: businessId } });
      }
    }
    if (!businessId) {
      this.logger.error(`Could not determine businessId via GET /v1/introspect for org ${organizationId} — webhook subscription blocked`);
      throw new BadRequestException(
        "No Moniepoint business is selected for this organization. Click Change Credentials, re-enter your API key and pick your business.",
      );
    }

    const endpointUrl = `${webhookBaseUrl.replace(/\/$/, '')}/api/v1/webhooks/moniepoint`;

    // Confirmed via a 404 ("No endpoint POST /v1/webhook-subscriptions") when this was first
    // tried on the "channel" host — this lives on posApiBaseUrl, same as /v1/introspect, not on
    // the "channel" host that /v1/auth and /v1/transactions use.
    const subscription = await this.makeRequest<{ id: string; endpointUrl: string; eventTypes: string[]; status: string }>(
      '/v1/webhook-subscriptions',
      {
        endpointUrl,
        eventTypes: [WEBHOOK_EVENT_TYPE, ...TRANSFER_WEBHOOK_EVENT_TYPES],
        // Moniepoint's schema wants this as a JSON number, not a string — safe to convert since
        // real values (confirmed up to 10 digits) are well within JS's safe-integer range.
        businessId: Number(businessId),
      },
      apiKey,
      'POST',
      this.posApiBaseUrl,
    );

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { moniepointWebhookSubscriptionId: subscription.id },
    });

    this.logger.log(`Moniepoint webhook subscription ${subscription.id} created for org ${organizationId} -> ${endpointUrl}`);
    return subscription;
  }

  /**
   * Looks up the business(es) associated with this API Key via Moniepoint's documented Key
   * Introspection endpoint — confirmed to return a `businesses: [{ id, businessName }]` array.
   * Lives on posApiBaseUrl (confirmed from docs.pos.moniepoint.com), authenticated with the raw
   * clientSecret/"API Key" directly as the Bearer value — not an OAuth token (see subscribeToWebhook).
   * Fails closed (returns null, logged) on ANY error rather than throwing — a wrong guess here
   * should degrade to the manual businessId field, not break the whole webhook subscription flow.
   * If more than one business is linked to this key we also bail out rather than picking arbitrarily.
   */
  private async fetchBusinessIdFromIntrospect(apiKey: string): Promise<string | null> {
    let result: { businesses?: { id: number; businessName: string }[] };
    try {
      result = await this.makeRequest<{ businesses?: { id: number; businessName: string }[] }>(
        '/v1/introspect',
        undefined,
        apiKey,
        'GET',
        this.posApiBaseUrl,
      );
    } catch (error) {
      this.logger.warn(`GET /v1/introspect at ${this.posApiBaseUrl} failed — falling back to manual businessId: ${error instanceof Error ? error.message : 'unknown error'}`);
      return null;
    }

    const businesses = result?.businesses ?? [];
    if (businesses.length === 0) {
      this.logger.warn('GET /v1/introspect returned no linked businesses for these credentials');
      return null;
    }
    if (businesses.length > 1) {
      this.logger.warn(
        `GET /v1/introspect returned ${businesses.length} linked businesses — can't safely auto-select one. ` +
          `Businesses: ${businesses.map((b) => `${b.id} (${b.businessName})`).join(', ')}`,
      );
      return null;
    }
    return String(businesses[0].id);
  }

  /**
   * Stores the webhook secret the restaurant copies out of their Moniepoint dashboard after
   * creating the subscription above — see subscribeToWebhook. Encrypted at rest like clientSecret.
   */
  async setWebhookSecret(organizationId: string, webhookSecret: string) {
    const organization = await this.prisma.organization.findUnique({ where: { id: organizationId } });
    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { moniepointWebhookSecretEncrypted: encryptSecret(webhookSecret, this.encryptionKey) },
    });

    return { success: true };
  }

  /**
   * Signature check as Moniepoint documents it (Webhooks page): Base64 HMAC-SHA256 of
   * `<webhook id>__<timestamp>__<raw body>` with the subscription's secret. Mismatches are still
   * only logged: see the TODO(security) on the controller.
   */
  verifyWebhookSignature(rawBody: string, webhookId: string, timestamp: string, receivedSignature: string, secret: string): { valid: boolean; computedSignature: string } {
    const signedPayload = `${webhookId}__${timestamp}__${rawBody}`;
    const computedSignature = createHmac('sha256', secret).update(signedPayload).digest('base64');
    return { valid: computedSignature === receivedSignature, computedSignature };
  }

  /**
   * Parses a real Moniepoint webhook delivery and routes it into attemptAmountReconciliation.
   * Neither a card swipe nor a bank transfer carries a merchantReference we control (there's no
   * push step anymore) — every delivery is classified by eventType/transactionType and
   * reconciled against open orders purely by amount.
   *
   * Logs a computed-vs-received signature comparison but does NOT reject on mismatch — see the
   * SECURITY GAP note on verifyWebhookSignature for why, and what has to change before this is safe.
   */
  async processIncomingWebhook(rawBody: string, webhookId: string, timestamp: string, signature: string) {
    let parsed: any;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new BadRequestException('Invalid JSON payload');
    }

    const data = parsed?.data ?? parsed;
    const transactionStatus: string | undefined = data?.transactionStatus;
    const responseCode: string | undefined = data?.responseCode;

    const eventType: string | undefined = parsed?.eventType ?? parsed?.type ?? parsed?.event;
    const dataTransactionType: string | undefined = data?.transactionType;
    this.logger.log(`Moniepoint webhook received — eventType="${eventType ?? 'unknown'}" transactionType="${dataTransactionType ?? 'unknown'}" status="${transactionStatus ?? 'unknown'}"`);

    if (webhookId && timestamp && signature) {
      const businessId: string | undefined = data?.businessId !== undefined ? String(data.businessId) : undefined;
      const organization = businessId ? await this.prisma.organization.findFirst({ where: { moniepointBusinessId: businessId } }) : null;
      if (organization?.moniepointWebhookSecretEncrypted) {
        const secret = decryptSecret(organization.moniepointWebhookSecretEncrypted, this.encryptionKey);
        const { valid } = this.verifyWebhookSignature(rawBody, webhookId, timestamp, signature, secret);
        if (valid) {
          this.logger.log(`Moniepoint webhook signature verified for org ${organization.id}`);
        } else {
          this.logger.warn(`Moniepoint webhook signature MISMATCH for org ${organization.id} (webhook ${webhookId}). Not rejecting yet.`);
        }
      } else {
        this.logger.warn(`Could not verify webhook signature — no org/webhook secret resolved from businessId=${businessId ?? 'unknown'}`);
      }
    }

    if (transactionStatus === 'PENDING') {
      return { received: true, stillPending: true };
    }
    // Real deliveries have been observed using both 'APPROVED' and 'SUCCESSFUL' for success,
    // alongside a responseCode of '00' — accept any of the three rather than assuming one.
    // Moniepoint's own sample POS transfer is COMPLETED / 20000 / APPROVED; all three must match.
    const isCompletedApproved =
      transactionStatus === 'COMPLETED' && responseCode === '20000' && String(data?.responseMessage).toUpperCase() === 'APPROVED';
    const isSuccess =
      transactionStatus === 'APPROVED' || transactionStatus === 'SUCCESSFUL' || responseCode === '00' || isCompletedApproved;
    if (!isSuccess) {
      // Amount and reference are logged so a status we don't recognise (e.g. COMPLETED) can be
      // matched against the payment in Moniepoint. Sender details stay out of the logs.
      this.logger.log(
        `Moniepoint webhook not a success (status=${transactionStatus ?? 'unknown'}, responseCode=${responseCode ?? 'unknown'}, responseMessage=${data?.responseMessage ?? 'none'}) — nothing to reconcile. ` +
          `amountKobo=${data?.amount ?? 'none'} ref=${data?.transactionReference ?? 'none'} businessId=${data?.businessId ?? 'none'} ` +
          `eventType=${eventType ?? 'unknown'} fields=${Object.keys(data ?? {}).join(',')}`,
      );
      return { received: true };
    }

    const looksLikeTransfer =
      (typeof eventType === 'string' && eventType.toUpperCase().includes('TRANSFER')) ||
      (typeof dataTransactionType === 'string' && dataTransactionType.toUpperCase().includes('TRANSFER'));

    const source = looksLikeTransfer ? 'TRANSFER' : 'CARD';
    const result = await this.reconcileOnce(data, source);
    await this.rememberSender(data, source);
    return result;
  }

  // Runs after the money is recorded and never fails the delivery: who paid is extra information.
  private async rememberSender(data: any, source: 'TRANSFER' | 'CARD'): Promise<void> {
    const reference: string | undefined = data?.transactionReference || undefined;
    if (!reference || data?.businessId === undefined) return;
    try {
      const organization = await this.prisma.organization.findFirst({ where: { moniepointBusinessId: String(data.businessId) } });
      if (!organization) return;
      await saveSender(this.prisma, organization.id, data, source);
      await syncSenderCustomer(this.prisma, organization.id, reference);
    } catch (err) {
      this.logger.error(`Could not record the sender of Moniepoint transaction ${reference}`, err);
    }
  }

  /**
   * Reconciles a Moniepoint transaction (a card swipe on the restaurant's terminal, or a bank
   * transfer straight into the restaurant's known account) against an open order — purely by
   * amount, since neither carries a merchantReference we control. Auto-confirms only when exactly
   * one open order's outstanding balance falls within AMOUNT_MATCH_TOLERANCE_KOBO of the
   * transaction amount; any ambiguity (zero or multiple matches within tolerance) is logged and
   * left for manual reconciliation rather than guessed at, since a wrong auto-match would mark the
   * wrong order paid.
   */
  /**
   * Moniepoint can tell us about one transaction more than once (a retry, or COMPLETED as well as
   * APPROVED), so a transaction reference is only ever processed once per business. What's already
   * recorded covers a later delivery; the claim row covers two arriving at the same moment.
   */
  private async reconcileOnce(data: any, source: 'TRANSFER' | 'CARD'): Promise<{ received: boolean; reconciled?: boolean; reason?: string }> {
    const reference: string | undefined = data?.transactionReference || undefined;
    const businessId: string | undefined = data?.businessId !== undefined ? String(data.businessId) : undefined;
    const organization =
      reference && businessId ? await this.prisma.organization.findFirst({ where: { moniepointBusinessId: businessId } }) : null;
    // Without a reference or a business there is nothing to compare; reconciliation reports the latter.
    if (!reference || !organization) return this.attemptAmountReconciliation(data, source);

    const organizationId = organization.id;
    const duplicate = () => {
      this.logger.log(`Moniepoint transaction ${reference} for org ${organizationId} was already processed — ignored`);
      return { received: true, reason: 'Already processed' };
    };

    const [payment, queued] = await Promise.all([
      this.prisma.payment.findFirst({ where: { organizationId, moniepointReference: reference }, select: { id: true } }),
      this.prisma.moniepointUnreconciledTransfer.findFirst({ where: { organizationId, transactionReference: reference }, select: { id: true } }),
    ]);
    if (payment || queued) return duplicate();

    // A claim with nothing recorded behind it after this long was left by a delivery that died.
    await this.prisma.moniepointReferenceClaim.deleteMany({
      where: { organizationId, reference, createdAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
    });
    const claim = await this.prisma.moniepointReferenceClaim.createMany({
      data: [{ organizationId, reference }],
      skipDuplicates: true,
    });
    if (claim.count === 0) return duplicate();

    try {
      return await this.attemptAmountReconciliation(data, source);
    } catch (err) {
      await this.prisma.moniepointReferenceClaim.deleteMany({ where: { organizationId, reference } });
      throw err;
    }
  }

  private async attemptAmountReconciliation(data: any, source: 'TRANSFER' | 'CARD'): Promise<{ received: boolean; reconciled?: boolean; reason?: string }> {
    // data.amount is in kobo — confirmed from real webhook payloads (e.g. amount:1081000 for a
    // ₦10,810 purchase). Orders store totals in plain Naira, so convert before comparing.
    const amount = Number(data?.amount) / 100;
    const businessId: string | undefined = data?.businessId !== undefined ? String(data.businessId) : undefined;
    const transactionReference: string | undefined = data?.transactionReference;
    const label = source === 'TRANSFER' ? 'Transfer' : 'Card payment';

    if (!amount || !businessId) {
      this.logger.warn(`${label} event missing amount or businessId — cannot reconcile. amount=${data?.amount} businessId=${data?.businessId}`);
      return { received: true, reason: 'Missing amount or businessId' };
    }

    const organization = await this.prisma.organization.findFirst({ where: { moniepointBusinessId: businessId } });
    if (!organization) {
      this.logger.warn(`${label} event for businessId ${businessId} — no matching organization found`);
      return { received: true, reason: 'No matching organization' };
    }

    const candidates = await this.prisma.order.findMany({
      where: { organizationId: organization.id, status: { in: PAYABLE_STATUSES } },
      include: { table: { select: { name: true } } },
    });
    const amountKobo = Math.round(amount * 100);
    const matches = candidates.filter(
      (o) => Math.abs(Math.round((Number(o.total) - Number(o.amountPaid)) * 100) - amountKobo) <= AMOUNT_MATCH_TOLERANCE_KOBO,
    );
    // Table name (falling back to the order source, e.g. "Hotel Room Service") plus the
    // outstanding balance — an order has no human-facing short code, only a UUID `id`, so this is
    // what actually lets a human reviewing matchReason tell two ambiguous candidates apart.
    const describeOrderForReview = (o: (typeof matches)[number]) =>
      `${o.table?.name ?? o.source} (₦${(Number(o.total) - Number(o.amountPaid)).toLocaleString()} due)`;

    this.logger.log(
      `${label} reconciliation for org ${organization.id}: amount=${amount} ref=${transactionReference ?? 'none'} — ` +
        `${candidates.length} open order(s), ${matches.length} within ±₦${AMOUNT_MATCH_TOLERANCE_KOBO / 100} of this amount` +
        (matches.length > 0 ? `: [${matches.map((o) => `${o.id} (₦${Number(o.total) - Number(o.amountPaid)})`).join(', ')}]` : ''),
    );

    if (matches.length === 0) {
      const linked = await this.linkToHandRecordedPayment(organization.id, amount, transactionReference, source, data?.metaData);
      if (linked) {
        this.analytics?.capture(organization.id, 'moniepoint_payment_linked_to_hand_close', { source, amount });
        return { received: true, reconciled: true, reason: 'Already recorded by hand' };
      }
    }

    if (matches.length !== 1) {
      const matchReason =
        matches.length === 0
          ? 'No matching order'
          : `Ambiguous — multiple matching orders: ${matches.map(describeOrderForReview).join(', ')}`;
      this.logger.warn(
        matches.length === 0
          ? `${label} of ₦${amount} for org ${organization.id} matched no open order — needs manual reconciliation.`
          : `${label} of ₦${amount} for org ${organization.id} matched ${matches.length} open orders — ambiguous, needs manual reconciliation. Candidates: ${matches.map((o) => o.id).join(', ')}`,
      );
      // Parse the nested metaData string (customerName/customerAccountNumber/customerBank/narration
      // on real transfer deliveries — see TRANSFER_WEBHOOK_EVENT_TYPES comment) so a human reviewing
      // this later has sender identity to go on, not just an amount. Card events don't carry this.
      const senderMetadata = parseSenderMetadata(data?.metaData);
      await this.prisma.moniepointUnreconciledTransfer.create({
        data: {
          organizationId: organization.id,
          amount,
          transactionReference,
          senderMetadata,
          matchReason,
          source,
        },
      });
      this.analytics?.capture(organization.id, 'moniepoint_payment_unreconciled', {
        source,
        amount,
        reason: matches.length === 0 ? 'no_match' : 'ambiguous',
        candidates: matches.length,
      });
      return { received: true, reconciled: false, reason: matches.length === 0 ? 'No matching order' : 'Ambiguous — multiple matching orders' };
    }

    const order = matches[0];
    const paymentMethod = source === 'TRANSFER' ? 'MONIEPOINT_TRANSFER' : 'MONIEPOINT_POS';
    await this.closeOrderForAutoMatch(organization.id, order, amount, transactionReference, paymentMethod);
    this.analytics?.capture(organization.id, 'moniepoint_payment_reconciled', { source, amount, auto: true });

    this.logger.log(`${label} of ₦${amount} auto-reconciled to order ${order.id} for org ${organization.id} (ref ${transactionReference ?? 'none'})`);
    return { received: true, reconciled: true };
  }

  /**
   * The webhook for a payment staff already recorded by hand: the cashier closed the order (as
   * "Moniepoint transfer", "Card (MP)" or whatever the business calls it) as soon as the guest showed
   * the transfer, and Moniepoint's confirmation arrived a few minutes later, when no open order owed
   * that amount any more. Without this it sits in Unreconciled Transfers as "No matching order" and
   * the money looks unaccounted for.
   *
   * Links only when exactly one hand-recorded payment for this amount (within ₦1) was made in the
   * last LATE_WEBHOOK_LINK_WINDOW_MS and isn't already linked to a Moniepoint payment. Nothing is
   * added to the order: the hand payment keeps its amount and gains Moniepoint's reference, and its
   * method is changed to Moniepoint's when the cashier picked one that disagrees (Cash for a transfer,
   * see moniepointMethodToCorrectTo), the cashier's choice kept in originalPaymentMethod; the transfer
   * is recorded as resolved against that order. Returns false (and the
   * caller queues it as before) when there is no single fit.
   */
  private async linkToHandRecordedPayment(
    organizationId: string,
    amount: number,
    transactionReference: string | undefined,
    source: 'TRANSFER' | 'CARD',
    metaData: unknown,
  ): Promise<boolean> {
    const candidates = await this.prisma.payment.findMany({
      where: {
        organizationId,
        orderId: { not: null },
        isAutoRecorded: false,
        moniepointReference: null,
        paymentMethod: { notIn: NOT_HAND_RECORDED_METHODS },
        amount: { gte: amount - 1, lte: amount + 1 },
        createdAt: { gte: new Date(Date.now() - LATE_WEBHOOK_LINK_WINDOW_MS) },
      },
      include: { order: { select: { source: true, table: { select: { name: true } } } } },
      take: 2,
    });
    if (candidates.length !== 1) {
      if (candidates.length > 1) {
        this.logger.warn(`Payment of ₦${amount} for org ${organizationId} fits more than one order closed by hand — left for review`);
      }
      return false;
    }
    const payment = candidates[0];
    const where = payment.order?.table?.name ?? payment.order?.source ?? 'the order';
    const at = payment.createdAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });

    return this.prisma.$transaction(async (tx) => {
      const corrected = await moniepointMethodToCorrectTo(tx, organizationId, payment.paymentMethod, source);
      // Claim the hand payment, so a second delivery or a second same-amount payment can't link to it.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, moniepointReference: null },
        data: {
          moniepointReference: transactionReference ?? `linked:${Date.now()}`,
          ...(corrected ? { paymentMethod: corrected, originalPaymentMethod: payment.paymentMethod } : {}),
        },
      });
      if (claimed.count === 0) return false;
      await tx.moniepointUnreconciledTransfer.create({
        data: {
          organizationId,
          amount,
          transactionReference,
          senderMetadata: parseSenderMetadata(metaData),
          source,
          matchReason: 'No matching order (it was already closed by hand)',
          status: 'RESOLVED',
          resolutionType: 'ORDER',
          resolvedOrderId: payment.orderId,
          resolvedAt: new Date(),
          resolutionNotes:
            `Already recorded by hand on ${where} as ${payment.paymentMethod} at ${at}; linked automatically, nothing added` +
            (corrected ? `. Moniepoint says this came in by ${source === 'CARD' ? 'card' : 'transfer'}, so the payment was changed from ${payment.paymentMethod}` : ''),
        },
      });
      this.logger.log(`Payment of ₦${amount} for org ${organizationId} linked to hand-recorded payment ${payment.id} (ref ${transactionReference ?? 'none'})`);
      return true;
    });
  }

  // Shared by the auto-match path above and the manual "assign" endpoint below — closes the order,
  // records the Payment, deducts inventory, and flips the table, same as a normal reconciliation.
  // `recordedById` is only set on a manual assignment (a human picked this order); auto-matches
  // have no user to attribute it to.
  private async closeOrderForAutoMatch(
    organizationId: string,
    order: { id: string; total: Prisma.Decimal | number | string; amountPaid: Prisma.Decimal | number | string; tableId: string | null },
    amount: number,
    transactionReference: string | undefined,
    paymentMethod: string,
    recordedById?: string,
  ) {
    // Mirrors OrdersService.closeWithPayment's semantics exactly — amountPaid ACCUMULATES on top of
    // whatever's already been recorded (e.g. a prior partial cash payment), and the order only
    // actually closes once that total covers the bill; a transfer that's merely part of a split
    // payment leaves the order in CLOSED_UNPAID (still payable, still shows a running balance) for
    // the rest to be collected normally. The original version of this method set amountPaid to just
    // the transfer's own amount and force-closed unconditionally — harmless for the narrow case it
    // was written for (a transfer that happens to equal the *entire* outstanding balance, with
    // nothing paid before it), but silently wrong the moment any other payment touches the same
    // order, which the manual "Apply to Order" flow (assignUnreconciledTransfer) makes easy to hit.
    const outstandingBefore = Number(order.total) - Number(order.amountPaid);
    const varianceKobo = Math.round(outstandingBefore * 100) - Math.round(amount * 100);
    const rawAmountPaid = Math.round((Number(order.amountPaid) + amount) * 100) / 100;
    // A Moniepoint payment within MONIEPOINT_WRITEOFF_TOLERANCE of the full balance is treated as
    // paid in full. `amount` (what was actually received) still gets recorded as-is on the Payment
    // row below, only the Order's amountPaid/status reflect the write-off.
    const { amountPaid: newAmountPaid, isComplete: isFinalPayment, writeOff } = resolvePayment(
      rawAmountPaid,
      Number(order.total),
      MONIEPOINT_WRITEOFF_TOLERANCE,
    );
    let orderClosed = false;
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: { id: order.id, status: { in: PAYABLE_STATUSES } },
        data: isFinalPayment
          ? { amountPaid: newAmountPaid, status: 'CLOSED_PAID', closedAt: new Date() }
          : { amountPaid: newAmountPaid, status: 'CLOSED_UNPAID' },
      });

      await tx.payment.create({
        data: {
          organizationId,
          orderId: order.id,
          recordedById,
          amount,
          paymentMethod,
          paymentDate: new Date(),
          moniepointReference: transactionReference,
          isAutoRecorded: !recordedById,
          notes:
            result.count === 0
              ? 'Received after order was already closed/cancelled — needs manual review'
              : !isFinalPayment
                ? `Partial payment — ₦${rawAmountPaid} of ₦${order.total} paid so far`
                : writeOff > 0
                  ? `Received ₦${amount} — ₦${writeOff} shortfall written off (within tolerance)`
                  : varianceKobo !== 0
                    ? `${recordedById ? 'Manually reconciled' : 'Auto-reconciled within tolerance'} — received ₦${amount}, outstanding was ₦${outstandingBefore} (₦${Math.abs(varianceKobo) / 100} ${varianceKobo > 0 ? 'short' : 'over'})`
                    : undefined,
        },
      });

      if (result.count === 0 || !isFinalPayment) return;
      orderClosed = true;

      await this.inventoryService.deductForOrder(tx, order.id, organizationId);
      if (order.tableId) {
        await tx.restaurantTable.update({ where: { id: order.tableId }, data: { status: 'NEEDS_CLEANING' } });
      }
    });

    // After the payment has committed, so loyalty can never fail it (the hourly job is the backstop).
    if (orderClosed) {
      void this.analytics?.milestone(organizationId, 'first_order_closed', async () => {
        return (await this.prisma.order.count({ where: { organizationId, status: 'CLOSED_PAID' } })) === 1;
      });
      await creditOrderSpendSafe(this.prisma, this.logger, order.id);
    }
  }

  async listUnreconciledTransfers(organizationId: string, status?: 'PENDING_REVIEW' | 'RESOLVED' | 'IGNORED') {
    return this.prisma.moniepointUnreconciledTransfer.findMany({
      where: { organizationId, status: status ?? 'PENDING_REVIEW' },
      orderBy: { createdAt: 'desc' },
      include: {
        resolvedOrder: { select: { id: true, source: true, total: true, table: { select: { name: true } } } },
        resolvedCustomer: { select: { id: true, name: true } },
        resolvedBy: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  // Pending Moniepoint payments that could be this order's, for Close & Pay to offer before staff
  // record the payment by hand under another type. Within ±₦50 of `amount` (what's about to be
  // paid; the order's outstanding balance when not given) and from the last 12 hours, closest
  // amount first. Ambiguous payments are included: a person looking at the order can tell.
  async suggestUnreconciledTransfersForOrder(organizationId: string, orderId: string, amount?: number) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, organizationId },
      select: { total: true, amountPaid: true, status: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (!PAYABLE_STATUSES.includes(order.status)) return [];
    const outstanding = Number(order.total) - Number(order.amountPaid);
    const target = amount ?? outstanding;
    if (!(target > 0)) return [];

    const tolerance = AMOUNT_MATCH_TOLERANCE_KOBO / 100;
    const rows = await this.prisma.moniepointUnreconciledTransfer.findMany({
      where: {
        organizationId,
        status: 'PENDING_REVIEW',
        createdAt: { gte: new Date(Date.now() - SUGGESTION_WINDOW_MS) },
        amount: { gte: target - tolerance, lte: target + tolerance },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rows
      // Never offer more than the order still owes (beyond the match band) — applying it would
      // overpay the order.
      .filter((r) => Number(r.amount) <= outstanding + tolerance)
      .sort((a, b) => Math.abs(Number(a.amount) - target) - Math.abs(Number(b.amount) - target))
      .slice(0, 5);
  }

  async assignUnreconciledTransfer(organizationId: string, id: string, orderId: string, userId: string) {
    const transfer = await this.prisma.moniepointUnreconciledTransfer.findFirst({ where: { id, organizationId } });
    if (!transfer) {
      throw new NotFoundException('Unreconciled transfer not found');
    }
    if (transfer.status !== 'PENDING_REVIEW') {
      throw new BadRequestException(`This transfer is already ${transfer.status.toLowerCase()}`);
    }

    const order = await this.prisma.order.findFirst({ where: { id: orderId, organizationId } });
    if (!order) {
      throw new NotFoundException('Order not found');
    }

    // Claim the transfer before recording anything, so two people applying the same payment (to the
    // same or to different orders) can't both succeed: Close & Pay offers it on every order that
    // owes that amount. If the payment then fails to record, hand the claim back.
    const claimed = await this.prisma.moniepointUnreconciledTransfer.updateMany({
      where: { id, organizationId, status: 'PENDING_REVIEW' },
      data: { status: 'RESOLVED', resolutionType: 'ORDER', resolvedOrderId: orderId, resolvedById: userId, resolvedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new BadRequestException('This payment has just been applied by someone else');
    }

    const paymentMethod = transfer.source === 'CARD' ? 'MONIEPOINT_POS' : 'MONIEPOINT_TRANSFER';
    try {
      await this.closeOrderForAutoMatch(organizationId, order, Number(transfer.amount), transfer.transactionReference ?? undefined, paymentMethod, userId);
    } catch (err) {
      await this.prisma.moniepointUnreconciledTransfer.update({
        where: { id },
        data: { status: 'PENDING_REVIEW', resolutionType: null, resolvedOrderId: null, resolvedById: null, resolvedAt: null },
      });
      throw err;
    }

    if (transfer.transactionReference) {
      await syncSenderCustomer(this.prisma, organizationId, transfer.transactionReference).catch((err) =>
        this.logger.error(`Could not add the sender of transfer ${id} as a customer`, err),
      );
    }

    return this.prisma.moniepointUnreconciledTransfer.findUniqueOrThrow({ where: { id } });
  }

  // For a transfer that isn't for any order — the customer was topping up their wallet balance
  // by bank transfer rather than paying for an order. Credits the transfer's amount straight to
  // their wallet (same ledger WalletService.topUp uses for a CASH/CARD top-up), so the money is
  // actually accounted for rather than just dismissed.
  async resolveUnreconciledTransferToWallet(organizationId: string, id: string, customerId: string, userId: string, notes?: string) {
    const transfer = await this.prisma.moniepointUnreconciledTransfer.findFirst({ where: { id, organizationId } });
    if (!transfer) {
      throw new NotFoundException('Unreconciled transfer not found');
    }
    if (transfer.status !== 'PENDING_REVIEW') {
      throw new BadRequestException(`This transfer is already ${transfer.status.toLowerCase()}`);
    }

    await this.walletService.topUp(organizationId, customerId, userId, {
      amount: Number(transfer.amount),
      paymentMethod: 'BANK_TRANSFER',
      reference: transfer.transactionReference ?? undefined,
      notes: notes ?? 'Wallet top-up via unreconciled Moniepoint transfer',
      // Deterministic from the transfer being resolved exactly once, rather than a fresh UUID —
      // a retry of this same resolve call (e.g. a dropped response) can't double-credit the wallet.
      clientRequestId: id,
    });

    return this.prisma.moniepointUnreconciledTransfer.update({
      where: { id },
      data: {
        status: 'RESOLVED',
        resolutionType: 'WALLET_TOPUP',
        resolvedCustomerId: customerId,
        resolvedById: userId,
        resolvedAt: new Date(),
        resolutionNotes: notes,
      },
    });
  }

  async ignoreUnreconciledTransfer(organizationId: string, id: string, userId: string, notes?: string) {
    const transfer = await this.prisma.moniepointUnreconciledTransfer.findFirst({ where: { id, organizationId } });
    if (!transfer) {
      throw new NotFoundException('Unreconciled transfer not found');
    }
    if (transfer.status !== 'PENDING_REVIEW') {
      throw new BadRequestException(`This transfer is already ${transfer.status.toLowerCase()}`);
    }

    return this.prisma.moniepointUnreconciledTransfer.update({
      where: { id },
      data: { status: 'IGNORED', resolutionType: 'OTHER', resolvedById: userId, resolvedAt: new Date(), resolutionNotes: notes },
    });
  }

  private async getAccessToken(organizationId: string, clientId: string, clientSecretEncrypted: string): Promise<string> {
    const organization = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { moniepointAccessToken: true, moniepointAccessTokenExpiresAt: true },
    });

    if (
      organization?.moniepointAccessToken &&
      organization.moniepointAccessTokenExpiresAt &&
      organization.moniepointAccessTokenExpiresAt.getTime() - TOKEN_REFRESH_BUFFER_MS > Date.now()
    ) {
      return organization.moniepointAccessToken;
    }

    const clientSecret = decryptSecret(clientSecretEncrypted, this.encryptionKey);
    const auth = await this.makeRequest<MoniepointAuthResponse>('/v1/auth', { clientId, clientSecret });

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        moniepointAccessToken: auth.accessToken,
        moniepointAccessTokenExpiresAt: new Date(Date.now() + auth.expiresIn * 1000),
      },
    });

    return auth.accessToken;
  }

}
