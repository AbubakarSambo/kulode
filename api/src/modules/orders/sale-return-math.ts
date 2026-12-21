/**
 * What a shopper gets back for returned goods. Works in kobo so nothing drifts.
 *
 * A returned line gets its price share of everything the order was charged beyond delivery: its
 * part of the discount comes off, its part of VAT and service charge goes on. That is
 * line price x (total - delivery) / subtotal, which is exact for an order with one rate and a fair
 * split when rates differ. When a return takes back the last of what was bought, it gets whatever
 * is left of the order, so a full return adds up to exactly what was paid, to the kobo.
 */
export interface ReturnableOrder {
  subtotalK: number;
  totalK: number;
  deliveryFeeK: number;
  vatAmountK: number;
  /** Money already handed back by earlier returns. */
  refundedK: number;
}

export interface ReturnLineInput {
  /** Full line amount, in kobo, for the whole quantity sold. */
  lineAmountK: number;
  quantitySold: number;
  quantityReturned: number;
}

export function computeReturnRefund(order: ReturnableOrder, lines: ReturnLineInput[], returnsEverythingLeft: boolean) {
  const chargeableK = order.totalK - order.deliveryFeeK;
  const factor = order.subtotalK > 0 ? chargeableK / order.subtotalK : 0;

  const perLine = lines.map((l) => {
    const priceK = Math.round((l.lineAmountK * l.quantityReturned) / l.quantitySold);
    return Math.round(priceK * factor);
  });

  let totalK = perLine.reduce((a, b) => a + b, 0);
  if (returnsEverythingLeft) {
    const leftK = chargeableK - order.refundedK;
    const diff = leftK - totalK;
    if (perLine.length > 0) perLine[perLine.length - 1] += diff;
    totalK = leftK;
  }

  const vatK = chargeableK > 0 ? Math.round((order.vatAmountK * totalK) / chargeableK) : 0;
  return { perLineK: perLine, totalK, vatK };
}
