/** How long a guest has to pay before the checkout lapses. */
export const PAYMENT_WINDOW_MINUTES = 45;
/** A payment confirmed later than this after the guest paid is too stale to start cooking unasked. */
export const MAX_CONFIRMATION_DELAY_MINUTES = 60;

/** "HH:MM" opening hours in the given timezone; a closing time before the opening time spans midnight. */
export function isOpenAt(now: Date, opensAt: string, closesAt: string, timezone: string): boolean {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return opensAt <= closesAt ? time >= opensAt && time <= closesAt : time >= opensAt || time <= closesAt;
}

/** Guest-typed text ends up on thermal printers, where control characters are printer commands. */
export function cleanText(value: string | undefined): string {
  return (value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Why money that arrived must not start an order, or null when it is good. */
export function paymentProblem(
  checkout: { chargeAmount: number; expiresAt: Date },
  payment: { amount: number; currency: string; paid_at: string },
  now: Date,
): string | null {
  const paid = payment.amount / 100;
  const paidAt = new Date(payment.paid_at);
  if (payment.currency !== 'NGN') return `Paid in ${payment.currency}, expected NGN`;
  if (paid < checkout.chargeAmount - 0.01) return `Paid ${paid.toFixed(2)}, expected ${checkout.chargeAmount.toFixed(2)}`;
  if (paidAt > checkout.expiresAt) return 'Paid after the checkout had expired';
  if (now.getTime() - paidAt.getTime() > MAX_CONFIRMATION_DELAY_MINUTES * 60_000) {
    return 'Payment was confirmed too long after the guest paid';
  }
  return null;
}
