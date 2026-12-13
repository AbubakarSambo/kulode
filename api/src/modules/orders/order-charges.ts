import { Prisma } from '@prisma/client';

export interface ChargeRates {
  taxRate: Prisma.Decimal | number;
  entertainmentTaxRate: Prisma.Decimal | number;
  serviceChargeRate: Prisma.Decimal | number;
}

// "Charges" rather than "tax" since service charge is a fee, not a tax — kept out of taxAmount,
// callers add serviceChargeAmount into the order total separately.
export function computeOrderCharges(
  subtotal: number,
  rates: ChargeRates,
  applyVat: boolean,
  applyEntertainmentTax: boolean,
  applyServiceCharge: boolean,
) {
  const amount = (applies: boolean, rate: Prisma.Decimal | number) =>
    Math.round(subtotal * ((applies ? Number(rate) : 0) / 100) * 100) / 100;
  const vatAmount = amount(applyVat, rates.taxRate);
  const entertainmentTaxAmount = amount(applyEntertainmentTax, rates.entertainmentTaxRate);
  const serviceChargeAmount = amount(applyServiceCharge, rates.serviceChargeRate);
  return { vatAmount, entertainmentTaxAmount, serviceChargeAmount, taxAmount: vatAmount + entertainmentTaxAmount };
}

/**
 * The pre-tax discount that makes an order come to exactly `targetTotal` once VAT, entertainment tax,
 * service charge and delivery are added back. Discounts come off the subtotal before charges are
 * computed, so a discount of D lowers the total by about D x (1 + the charge rates), not D. Each
 * charge is rounded to the kobo separately, so the closed-form answer is nudged a few kobo either
 * way until the real total matches (or comes as close as it can).
 */
export function discountForTargetTotal(
  subtotal: number,
  targetTotal: number,
  deliveryFee: number,
  rates: ChargeRates,
  applyVat: boolean,
  applyEntertainmentTax: boolean,
  applyServiceCharge: boolean,
) {
  const rate = (applies: boolean, r: Prisma.Decimal | number) => (applies ? Number(r) : 0) / 100;
  const factor = 1 + rate(applyVat, rates.taxRate) + rate(applyEntertainmentTax, rates.entertainmentTaxRate) + rate(applyServiceCharge, rates.serviceChargeRate);
  const cents = (n: number) => Math.round(n * 100);
  const totalFor = (discount: number) => {
    const after = subtotal - discount;
    const c = computeOrderCharges(after, rates, applyVat, applyEntertainmentTax, applyServiceCharge);
    return cents(after) + cents(c.taxAmount) + cents(c.serviceChargeAmount) + cents(deliveryFee);
  };
  const guess = cents(subtotal - (targetTotal - deliveryFee) / factor);
  let best = { discountCents: guess, diff: Infinity };
  for (let k = -5; k <= 5; k++) {
    const d = guess + k;
    if (d < 0 || d > cents(subtotal)) continue;
    const diff = Math.abs(totalFor(d / 100) - cents(targetTotal));
    if (diff < best.diff) best = { discountCents: d, diff };
  }
  return best.discountCents / 100;
}

export interface OrderChargeAmounts {
  subtotal: number;
  vatAmount: number;
  entertainmentTaxAmount: number;
  serviceChargeAmount: number;
  deliveryFee: number;
}

/**
 * Splits a paid order's charges between the lines it keeps and the lines moved off it, at the
 * rates the order was actually charged (not the business's current rates, which may have changed
 * since). The lines it keeps get each charge in proportion to their subtotal, rounded to the kobo;
 * the moved lines get the rest, so the two orders always add up to exactly the original. Delivery
 * stays with the original order.
 */
export function splitPaidOrderCharges(order: OrderChargeAmounts, movedSubtotal: number) {
  const kobo = (n: number) => Math.round(n * 100);
  const keptSubtotalK = kobo(order.subtotal) - kobo(movedSubtotal);
  const share = order.subtotal > 0 ? keptSubtotalK / kobo(order.subtotal) : 0;
  const keep = (amount: number) => Math.round(kobo(amount) * share);
  const kept = {
    subtotal: keptSubtotalK,
    vatAmount: keep(order.vatAmount),
    entertainmentTaxAmount: keep(order.entertainmentTaxAmount),
    serviceChargeAmount: keep(order.serviceChargeAmount),
    deliveryFee: kobo(order.deliveryFee),
  };
  const moved = {
    subtotal: kobo(movedSubtotal),
    vatAmount: kobo(order.vatAmount) - kept.vatAmount,
    entertainmentTaxAmount: kobo(order.entertainmentTaxAmount) - kept.entertainmentTaxAmount,
    serviceChargeAmount: kobo(order.serviceChargeAmount) - kept.serviceChargeAmount,
    deliveryFee: 0,
  };
  const naira = (c: typeof kept) => {
    const taxAmount = c.vatAmount + c.entertainmentTaxAmount;
    return {
      subtotal: c.subtotal / 100,
      vatAmount: c.vatAmount / 100,
      entertainmentTaxAmount: c.entertainmentTaxAmount / 100,
      serviceChargeAmount: c.serviceChargeAmount / 100,
      taxAmount: taxAmount / 100,
      total: (c.subtotal + taxAmount + c.serviceChargeAmount + c.deliveryFee) / 100,
    };
  };
  return { kept: naira(kept), moved: naira(moved) };
}
