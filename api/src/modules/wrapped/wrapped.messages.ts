// The WhatsApp message that carries a diner's link, and who may be sent it. Pure functions so the
// rules can be tested without WhatsApp or a database.

export type SendClass = 'READY' | 'QUEUED' | 'ALREADY_SENT' | 'NO_PHONE' | 'NO_CONSENT' | 'REVOKED';

export interface SendFacts {
  revokedAt: Date | null;
  sendStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED' | null;
  /** The diner agreed to be messaged (recorded by staff when they joined the loyalty programme). */
  hasConsent: boolean;
  hasPhone: boolean;
}

/**
 * Where a diner stands for "Send". Order matters: a turned-off link is never sent, one already sent
 * is not sent twice, then the two things the diner must have: a usable number and their agreement.
 * A FAILED or SKIPPED send is READY again so the owner can simply press Send once more.
 */
export function classifyForSend(f: SendFacts): SendClass {
  if (f.revokedAt) return 'REVOKED';
  if (f.sendStatus === 'SENT') return 'ALREADY_SENT';
  if (f.sendStatus === 'PENDING') return 'QUEUED';
  if (!f.hasPhone) return 'NO_PHONE';
  if (!f.hasConsent) return 'NO_CONSENT';
  return 'READY';
}

export const SEND_BLOCKED_REASON: Record<Exclude<SendClass, 'READY' | 'ALREADY_SENT'>, string> = {
  QUEUED: 'Already queued to send',
  NO_PHONE: 'No valid phone number on file',
  NO_CONSENT: 'This customer has not agreed to receive messages',
  REVOKED: 'This diner\'s link is turned off',
};

export function wrappedUrl(frontendBase: string, token: string): string {
  return `${frontendBase.replace(/\/$/, '')}/wrapped/${token}`;
}

/**
 * Values for the approved template's {{1}}..{{4}}. Suggested template text (category: Marketing):
 *
 *   Hi {{1}}, your {{2}} at {{3}} is ready. See how often you came, your favourite dish and more
 *   here: {{4}} Thanks for being a regular!
 *
 * No amount of money is ever part of it.
 */
export function wrappedMessageValues(firstName: string, year: number, restaurant: string, url: string): string[] {
  return [firstName || 'there', `${year} in review`, restaurant, url];
}
