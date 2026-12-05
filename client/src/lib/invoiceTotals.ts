// How an invoice's money adds up. A copy of api/src/modules/invoices/invoice-totals.ts (the source
// of truth), used by the invoice form for its live totals; invoiceTotals.test.ts fails if they differ.
//
//   line amount = quantity × unit price − line discount
//   subtotal    = sum of line amounts
//   total       = subtotal − invoice discount + VAT on what's left
//
// A discount is a % or a fixed ₦ amount. A fixed line discount comes off the line's total (not each
// unit). Neither kind can take a line or the invoice below zero: % is capped at 100 and a fixed
// amount at what it's taken off. The API used to accept any fixed invoice discount, so a request
// that skipped the form could save a negative total.

export type DiscountType = 'PERCENTAGE' | 'FIXED';

export interface LineInput {
  quantity: number;
  unitPrice: number;
  discountType?: string | null;
  discountValue?: number | null;
}

export interface LineTotals {
  discountType: DiscountType | null;
  discountValue: number;
  discountAmount: number;
  amount: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** ₦ taken off `base` by a discount; 0 when there is none. */
export function discountOff(base: number, type: string | null | undefined, value: number | null | undefined): number {
  const v = Number(value) || 0;
  if (v <= 0 || base <= 0) return 0;
  return type === 'FIXED' ? round2(Math.min(v, base)) : round2(base * (Math.min(v, 100) / 100));
}

export function lineTotals(line: LineInput): LineTotals {
  const gross = round2((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0));
  const value = Number(line.discountValue) || 0;
  const discountType: DiscountType | null = value > 0 ? (line.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE') : null;
  const discountAmount = discountOff(gross, discountType, value);
  return { discountType, discountValue: discountType ? value : 0, discountAmount, amount: round2(gross - discountAmount) };
}

export function invoiceTotals(
  lines: LineInput[],
  discount: { type?: string | null; value?: number | null },
  taxRate: number,
) {
  const computed = lines.map(lineTotals);
  const subtotal = round2(computed.reduce((sum, l) => sum + l.amount, 0));
  const discountType: DiscountType = discount.type === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const discountAmount = discountOff(subtotal, discountType, discount.value);
  const afterDiscount = round2(subtotal - discountAmount);
  const taxAmount = taxRate > 0 ? round2(afterDiscount * (taxRate / 100)) : 0;
  return {
    lines: computed,
    subtotal,
    discountType,
    // Stored as before: discountPercent holds the % (0 for a fixed discount), discountAmount the ₦ off
    discountPercent: discountType === 'FIXED' ? 0 : Math.min(Number(discount.value) || 0, 100),
    discountAmount,
    taxAmount,
    total: round2(afterDiscount + taxAmount),
  };
}

/**
 * The invoice discount as entered, read back from a stored invoice. A fixed discount keeps its
 * value in discountAmount (discountPercent is 0), so reading discountPercent alone, as edits used
 * to, silently dropped a fixed discount whenever the lines or VAT changed.
 */
export function storedInvoiceDiscount(invoice: { discountType: string; discountPercent: unknown; discountAmount: unknown }) {
  return {
    type: invoice.discountType,
    value: invoice.discountType === 'FIXED' ? Number(invoice.discountAmount) : Number(invoice.discountPercent),
  };
}
