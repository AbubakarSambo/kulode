// Which broad kind of money a payment method is, by name. Method names are free-form per org
// (PaymentType names like "Card (MP)" or "Bank Transfer", plus reserved literals such as
// MONIEPOINT_POS / MONIEPOINT_TRANSFER / WALLET), so match on a normalised name; anything
// unrecognised is 'other' rather than being silently mislabelled. Complimentary types aren't
// decided here — that's a flag on the PaymentType (isComplimentary).

export type PaymentMethodKind = 'cash' | 'card' | 'transfer' | 'wallet' | 'other';

export function classifyPaymentMethod(paymentMethod: string): PaymentMethodKind {
  const method = paymentMethod.toUpperCase().replace(/[\s-]+/g, '_');
  if (method === 'WALLET') return 'wallet';
  if (method === 'CASH') return 'cash';
  if (method.includes('TRANSFER')) return 'transfer';
  if (method.includes('CARD') || method.includes('POS') || method === 'PAYSTACK') return 'card';
  return 'other';
}

/**
 * A payment method as people should read it. Reserved codes are ALL_CAPS (BANK_TRANSFER,
 * MONIEPOINT_POS) and get title-cased; WALLET reads as "Customer Wallet". A PaymentType name the
 * business typed itself ("Card (Moniepoint)") is shown as typed. Same rules as the client's
 * formatPaymentMethod, so screens and printed reports agree.
 */
export function paymentMethodLabel(paymentMethod: string): string {
  if (!paymentMethod) return '';
  if (paymentMethod === 'WALLET') return 'Customer Wallet';
  if (!/^[A-Z0-9_]+$/.test(paymentMethod)) return paymentMethod;
  return paymentMethod
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}
