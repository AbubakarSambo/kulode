export interface DiscountToTotalOrder {
  subtotal: number
  total: number
  taxAmount: number
  serviceChargeAmount: number
  deliveryFee?: number | null
}

export interface DiscountToTotalPreview {
  discount: number
  charges: number
  total: number
}

/**
 * Previews the "set final total" discount before it is sent. Discounts come off the subtotal before
 * VAT and service charge, so the discount is the subtotal minus (target - delivery) / (1 + rate).
 * The rate is read back from the order's own figures, so it needs no tax settings. The server does
 * the exact kobo-level maths; this is only what the till shows. Returns null when the target is not
 * a real reduction on the bill.
 */
export function previewDiscountToTotal(order: DiscountToTotalOrder, target: number): DiscountToTotalPreview | null {
  // The API sends money as text, so convert first: adding two strings would join them.
  const fee = Number(order.deliveryFee ?? 0)
  const subtotal = Number(order.subtotal)
  const charges = Number(order.taxAmount) + Number(order.serviceChargeAmount)
  const base = Number(order.total) - fee - charges
  if (!(base > 0) || !Number.isFinite(target) || target <= fee) return null
  const factor = 1 + charges / base
  const fullTotal = subtotal * factor + fee
  if (target >= fullTotal - 0.005) return null
  const discount = Math.round((subtotal - (target - fee) / factor) * 100) / 100
  return { discount, charges: Math.round((target - fee - (subtotal - discount)) * 100) / 100, total: target }
}
