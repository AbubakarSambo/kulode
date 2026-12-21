import type { Order } from '@/types'

/**
 * About what a return will pay back, for showing before it is made. The server works the exact
 * figure out (and makes a final return add up to the kobo); this is the same rule without that
 * last adjustment: line price x (total - delivery) / subtotal, so the line's share of VAT and
 * service charge goes back and its share of any discount comes off.
 */
export function estimateReturnRefund(
  order: Pick<Order, 'subtotal' | 'total' | 'deliveryFee'>,
  picked: Array<{ unitPrice: number; amount: number; quantity: number; returning: number }>,
): number {
  const subtotal = Number(order.subtotal)
  if (subtotal <= 0) return 0
  const factor = (Number(order.total) - Number(order.deliveryFee ?? 0)) / subtotal
  const price = picked.reduce(
    (sum, l) => sum + (l.returning >= l.quantity ? l.amount : l.unitPrice * l.returning),
    0,
  )
  return Math.round(price * factor * 100) / 100
}
