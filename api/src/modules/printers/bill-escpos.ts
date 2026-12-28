// Builds a customer bill / receipt as raw ESC/POS text for a thermal printer — the print-agent
// counterpart of the browser-printed bill in client/src/lib/printBill.ts, laid out the same way.

import { formatUsd, usdLineAmount, usdTotal } from '../orders/usd-amount';

export interface BillReceipt {
  receiptNumber: string;
  createdAt: Date | string;
  closedAt?: Date | string | null;
  source: string;
  table?: { name: string } | null;
  customer?: { name: string; phone?: string | null } | null;
  loyalty?: { toNextReward: number | null; rewardsAvailable: number } | null;
  waiter?: { firstName: string; lastName: string } | null;
  items: Array<{ name: string; quantity: number; unitPrice: number; amount: number; usdUnitPrice?: number | null; notes?: string | null }>;
  subtotal: number;
  total: number;
  deliveryFee?: number;
  deliveryAreaName?: string | null;
  amountPaid: number;
  discountType?: string | null;
  discountPercent: number;
  discountAmount: number;
  vatApplied: boolean;
  vatRate: number;
  vatAmount: number;
  entertainmentTaxApplied: boolean;
  entertainmentTaxRate: number;
  entertainmentTaxAmount: number;
  serviceChargeApplied: boolean;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  payments: Array<{ amount: number; paymentMethod: string; paymentDate: Date | string }>;
  organization: {
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    currency?: string | null;
    receiptBankName?: string | null;
    receiptBankAccountNumber?: string | null;
    receiptBankAccountName?: string | null;
    receiptFooterMessage?: string | null;
  };
}

/** Kept in step with client/src/lib/printBill.ts and the settings page placeholder. */
const DEFAULT_FOOTER_MESSAGE = 'Thank you for dining with us!';

const ESC = '\x1b';
const GS = '\x1d';
const INIT = `${ESC}@`;
const BOLD_ON = `${ESC}E\x01`;
const BOLD_OFF = `${ESC}E\x00`;
const DOUBLE_HEIGHT_ON = `${GS}!\x01`;
const DOUBLE_HEIGHT_OFF = `${GS}!\x00`;
const CENTER = `${ESC}a\x01`;
const LEFT = `${ESC}a\x00`;
const CUT = `${GS}V\x00`;
const FEED_LINES = '\n\n\n\n\n\n';

/** Characters per line in the printer's standard font: 48 on an 80mm roll, 32 on a 58mm one. */
export function charsPerLine(paperWidthMm: number): number {
  return paperWidthMm === 58 ? 32 : 48;
}

// A thermal printer's built-in font only has plain ASCII — anything else (the naira sign,
// accented letters, curly quotes) prints as a random symbol. Swap in the closest plain character.
function ascii(value: string): string {
  return value
    .replace(/₦/g, 'N')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, '-')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?')
    .trim();
}

/** "Loyalty: NGN 32,000 to your next reward · 1 reward available" (null when there is nothing to say). */
export function loyaltyLine(loyalty: BillReceipt['loyalty'], format: (n: number) => string): string | null {
  if (!loyalty) return null;
  const parts: string[] = [];
  if (loyalty.toNextReward != null) parts.push(`${format(loyalty.toNextReward)} to your next reward`);
  if (loyalty.rewardsAvailable > 0) parts.push(`${loyalty.rewardsAvailable} reward${loyalty.rewardsAvailable === 1 ? '' : 's'} available`);
  return parts.length ? `Loyalty: ${parts.join(' · ')}` : null;
}

function money(amount: number): string {
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function percent(rate: number): string {
  return Number.isInteger(rate) ? `${rate}%` : `${rate.toFixed(1)}%`;
}

function dateTime(value: Date | string): string {
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    let rest = word;
    // A single word longer than the line (a long account name, an email) is cut to fit.
    while (rest.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(rest.slice(0, width));
      rest = rest.slice(width);
    }
    if (!current) current = rest;
    else if (current.length + 1 + rest.length <= width) current += ` ${rest}`;
    else {
      lines.push(current);
      current = rest;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

// "Left text ......... right text" on one line; when the left text is too long it wraps and the
// right text sits on its last line, so an amount always lines up against the right edge.
function row(left: string, right: string, width: number): string {
  const l = ascii(left);
  const r = ascii(right);
  const leftLines = wrap(l, Math.max(width - r.length - 1, 8));
  const last = leftLines.pop() ?? '';
  const gap = Math.max(width - last.length - r.length, 1);
  return [...leftLines, `${last}${' '.repeat(gap)}${r}`].map((line) => `${line}\n`).join('');
}

function centered(text: string, width: number): string {
  return wrap(ascii(text), width)
    .map((line) => `${line}\n`)
    .join('');
}

/**
 * Whether a receipt is for an order that has been settled, as opposed to a bill still waiting to
 * be paid. Normally that means a payment exists. An order that came to nothing (only zero-priced
 * items, e.g. a partner-covered meal) closes with no payment at all, so it counts once it's closed.
 * Kept in step with the same check in client/src/lib/printBill.ts.
 */
export function isReceiptSettled(receipt: Pick<BillReceipt, 'payments' | 'total' | 'closedAt'>): boolean {
  return receipt.payments.length > 0 || (receipt.total <= 0 && !!receipt.closedAt);
}

export function formatBillEscPos(receipt: BillReceipt, paperWidthMm = 80): string {
  const width = charsPerLine(paperWidthMm);
  const divider = `${'-'.repeat(width)}\n`;
  const isPaid = isReceiptSettled(receipt);
  const title = isPaid ? 'Receipt' : 'Pro Forma Receipt';
  const org = receipt.organization;
  const currency = ascii(org.currency || 'NGN');
  // Taxes and service charge are worked out on the subtotal after any discount, so that is the
  // base shown next to each rate — otherwise the printed sums don't add up.
  const taxableBase = receipt.subtotal - receipt.discountAmount;
  const out: string[] = [];

  out.push(INIT);
  out.push(CENTER, BOLD_ON, DOUBLE_HEIGHT_ON, centered(org.name, width), DOUBLE_HEIGHT_OFF, BOLD_OFF, LEFT);
  out.push(divider);
  out.push(row('Ticket', receipt.receiptNumber, width));
  out.push(row('Date', dateTime(receipt.closedAt ?? receipt.createdAt), width));
  if (receipt.waiter) out.push(row('Served by', `${receipt.waiter.firstName} ${receipt.waiter.lastName}`, width));
  out.push(`${ascii(receipt.source.replace(/_/g, ' '))}\n`);
  if (receipt.table) out.push(row('Table', receipt.table.name, width));
  if (receipt.customer) {
    const { name, phone } = receipt.customer;
    out.push(row('Customer', phone ? `${name} (${phone})` : name, width));
  }
  out.push(divider);
  out.push(CENTER, BOLD_ON, `${title}\n`, BOLD_OFF, LEFT, '\n');

  for (const item of receipt.items) {
    const usd = item.usdUnitPrice != null;
    out.push(BOLD_ON, row(`${item.quantity} x ${item.name}`, usd ? formatUsd(usdLineAmount(item)) : money(item.amount), width), BOLD_OFF);
    if (item.quantity > 1) out.push(`    ${usd ? formatUsd(item.usdUnitPrice!) : money(item.unitPrice)} each\n`);
    if (item.notes) out.push(...wrap(ascii(item.notes), width - 4).map((line) => `    ${line}\n`));
  }

  out.push(divider);
  out.push(row('Subtotal', money(receipt.subtotal), width));
  if (receipt.discountAmount > 0) {
    const label = receipt.discountType === 'PERCENTAGE' ? `Discount (${percent(receipt.discountPercent)})` : 'Discount';
    out.push(row(label, `-${money(receipt.discountAmount)}`, width));
  }
  if (receipt.vatApplied) {
    out.push(row(`VAT ${percent(receipt.vatRate)} on ${money(taxableBase)}`, money(receipt.vatAmount), width));
  }
  if (receipt.entertainmentTaxApplied) {
    out.push(
      row(
        `Ent. Tax ${percent(receipt.entertainmentTaxRate)} on ${money(taxableBase)}`,
        money(receipt.entertainmentTaxAmount),
        width,
      ),
    );
  }
  if (receipt.serviceChargeApplied) {
    out.push(
      row(
        `Service Charge ${percent(receipt.serviceChargeRate)} on ${money(taxableBase)}`,
        money(receipt.serviceChargeAmount),
        width,
      ),
    );
  }
  if (receipt.deliveryFee) {
    out.push(row(receipt.deliveryAreaName ? `Delivery - ${receipt.deliveryAreaName}`.slice(0, width - 12) : 'Delivery', money(receipt.deliveryFee), width));
  }
  out.push(BOLD_ON, DOUBLE_HEIGHT_ON, row('TOTAL', `${currency} ${money(receipt.total)}`, width), DOUBLE_HEIGHT_OFF, BOLD_OFF);
  const usdDue = usdTotal(receipt.items);
  if (usdDue > 0) out.push(BOLD_ON, row('US DOLLAR TOTAL', formatUsd(usdDue), width), BOLD_OFF);

  const hasBankDetails = !!(org.receiptBankName || org.receiptBankAccountNumber || org.receiptBankAccountName);
  if (isPaid) {
    out.push(divider);
    for (const payment of receipt.payments) {
      out.push(row(`${payment.paymentMethod} - ${dateTime(payment.paymentDate)}`, money(payment.amount), width));
    }
    out.push(divider);
    out.push(BOLD_ON, row('Paid', `${currency} ${money(receipt.amountPaid)}`, width), BOLD_OFF);
  } else if (hasBankDetails) {
    out.push(divider);
    out.push(CENTER, BOLD_ON, 'Pay by Transfer\n', BOLD_OFF, LEFT);
    if (org.receiptBankName) out.push(row('Bank', org.receiptBankName, width));
    if (org.receiptBankAccountNumber) out.push(row('Account No.', org.receiptBankAccountNumber, width));
    if (org.receiptBankAccountName) out.push(row('Account Name', org.receiptBankAccountName, width));
  }

  const loyaltyText = loyaltyLine(receipt.loyalty, (n) => `${currency} ${money(n)}`);
  if (loyaltyText) {
    out.push(divider);
    out.push(CENTER, ...wrap(ascii(loyaltyText), width).map((line) => `${line}\n`), LEFT);
  }

  out.push(divider);
  out.push(CENTER, centered(org.receiptFooterMessage?.trim() || DEFAULT_FOOTER_MESSAGE, width), '\n');
  if (org.address) out.push(centered(org.address, width));
  if (org.phone) out.push(centered(`Tel: ${org.phone}`, width));
  if (org.email) out.push(centered(org.email, width));
  out.push(LEFT, FEED_LINES, CUT);

  return out.join('');
}

/** What a return receipt shows. Built by SaleReturnsService.getReturnReceipt. */
export interface ReturnReceipt {
  returnNumber: string;
  /** The ticket number of the sale the goods came from. */
  receiptNumber: string;
  createdAt: Date | string;
  customer?: { name: string; phone?: string | null } | null;
  handledBy?: string | null;
  approvedBy?: string | null;
  reason: string;
  /** A payment method name, or WALLET for store credit. */
  refundMethod: string;
  lines: Array<{ name: string; quantity: number; amount: number; restocked: boolean }>;
  refundAmount: number;
  vatAmount: number;
  organization: BillReceipt['organization'];
}

/** The same way a return is described on screen and on paper. */
export function returnRefundLabel(refundMethod: string): string {
  if (refundMethod === 'WALLET') return 'Store credit';
  return refundMethod
    .split('_')
    .map((w) => (/^[A-Z0-9]+$/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w))
    .join(' ');
}

export function formatReturnEscPos(receipt: ReturnReceipt, paperWidthMm = 80): string {
  const width = charsPerLine(paperWidthMm);
  const divider = `${'-'.repeat(width)}\n`;
  const org = receipt.organization;
  const currency = ascii(org.currency || 'NGN');
  const out: string[] = [];

  out.push(INIT);
  out.push(CENTER, BOLD_ON, DOUBLE_HEIGHT_ON, centered(org.name, width), DOUBLE_HEIGHT_OFF, BOLD_OFF, LEFT);
  out.push(divider);
  out.push(row('Return', receipt.returnNumber, width));
  out.push(row('Sale', receipt.receiptNumber, width));
  out.push(row('Date', dateTime(receipt.createdAt), width));
  if (receipt.handledBy) out.push(row('Handled by', receipt.handledBy, width));
  if (receipt.approvedBy && receipt.approvedBy !== receipt.handledBy) out.push(row('Approved by', receipt.approvedBy, width));
  if (receipt.customer) {
    const { name, phone } = receipt.customer;
    out.push(row('Customer', phone ? `${name} (${phone})` : name, width));
  }
  out.push(divider);
  out.push(CENTER, BOLD_ON, 'Return Receipt\n', BOLD_OFF, LEFT, '\n');

  for (const line of receipt.lines) {
    out.push(BOLD_ON, row(`${line.quantity} x ${line.name}`, money(line.amount), width), BOLD_OFF);
    if (!line.restocked) out.push('    written off\n');
  }
  out.push(divider);
  if (receipt.vatAmount > 0) out.push(row('Includes VAT', money(receipt.vatAmount), width));
  out.push(BOLD_ON, DOUBLE_HEIGHT_ON, row('REFUND', `${currency} ${money(receipt.refundAmount)}`, width), DOUBLE_HEIGHT_OFF, BOLD_OFF);
  out.push(row('Paid back as', returnRefundLabel(receipt.refundMethod), width));
  out.push(divider);
  out.push(...wrap(`Reason: ${ascii(receipt.reason)}`, width).map((l) => `${l}\n`));
  out.push(divider);
  if (org.address) out.push(CENTER, centered(org.address, width));
  if (org.phone) out.push(CENTER, centered(`Tel: ${org.phone}`, width));
  out.push(LEFT, FEED_LINES, CUT);

  return out.join('');
}
