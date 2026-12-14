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

export interface PackDish {
  id: string;
  takeoutPackId: string | null;
}

/**
 * How many takeout packs an online order needs, by pack: one per portion of each dish that has a
 * pack assigned. A dish with none (drinks) adds nothing, and a pack never needs a pack itself.
 */
export function packQuantities(
  lines: Array<{ menuItemId: string; quantity: number }>,
  dishes: Map<string, PackDish>,
  packIds: Set<string>,
): Map<string, number> {
  const needed = new Map<string, number>();
  for (const line of lines) {
    const dish = dishes.get(line.menuItemId);
    if (!dish?.takeoutPackId || packIds.has(dish.id)) continue;
    const packId = dish.takeoutPackId;
    needed.set(packId, (needed.get(packId) ?? 0) + line.quantity);
  }
  return needed;
}

/**
 * The bold block at the top of a kitchen docket for an online order. Includes the guest's own note
 * ("no ice", an allergy) so the kitchen sees what the guest asked for; phone and address stay off,
 * the kitchen does not need them. Thermal printers only take plain ASCII.
 */
export function onlineDocketHeading(
  kind: 'DELIVERY' | 'PICKUP',
  customerName: string,
  deliveryAreaName: string | null | undefined,
  note: string | null | undefined,
): string {
  const noteLine = cleanText(note ?? undefined);
  return [`ONLINE ${kind} - ${customerName}`, deliveryAreaName, noteLine ? `NOTE: ${noteLine}` : null]
    .filter(Boolean)
    .join('\n')
    .replace(/[^\x20-\x7e\n]/g, '?');
}

/**
 * A dish is online if one of its live categories is shown online. With none, it is online unless it
 * was hidden: deleting a hidden category must not publish its dishes.
 */
export function isShownOnline(categories: { category: { isActive: boolean; showOnline: boolean } }[]): boolean {
  return (
    categories.some((c) => c.category.isActive && c.category.showOnline) ||
    categories.every((c) => c.category.showOnline)
  );
}

export const orderCode = (orderId: string) => `#${orderId.slice(0, 8).toUpperCase()}`;

export const nairaText = (amount: unknown) => `NGN ${Number(amount).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** Who hears about online orders: the number set for them, else the owner's (may list several). */
export function staffAlertNumbers(alertPhone?: string | null, ownerPhone?: string | null): string[] {
  return (alertPhone || ownerPhone || '').split(/[,;\n]/).map((p) => p.trim()).filter(Boolean);
}
