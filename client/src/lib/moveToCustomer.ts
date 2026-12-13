import type { Order } from '@/types'

/** How long after an order is paid a manager can still move items off it (matches the API). */
export const MOVE_TO_CUSTOMER_WINDOW_DAYS = 30

/**
 * What moving `movedSubtotal` worth of items off a paid order will charge the other customer:
 * the items plus their share of VAT, entertainment tax and service charge, rounded exactly as the
 * API does (the order keeping its share rounded to the kobo, the moved items taking the rest).
 */
export function moveToCustomerAmount(
  order: Pick<Order, 'subtotal' | 'vatAmount' | 'entertainmentTaxAmount' | 'serviceChargeAmount'>,
  movedSubtotal: number,
) {
  const kobo = (n: number) => Math.round(Number(n) * 100)
  const subtotalK = kobo(order.subtotal)
  if (subtotalK <= 0 || movedSubtotal <= 0) return 0
  const share = (subtotalK - kobo(movedSubtotal)) / subtotalK
  const movedShare = (amount: number) => kobo(amount) - Math.round(kobo(amount) * share)
  return (
    (kobo(movedSubtotal) +
      movedShare(order.vatAmount) +
      movedShare(order.entertainmentTaxAmount) +
      movedShare(order.serviceChargeAmount)) /
    100
  )
}

/** Whether a paid order can still have items moved to another customer, by age alone. */
export function withinMoveWindow(order: Pick<Order, 'closedAt' | 'createdAt'>, now = Date.now()) {
  const paidAt = new Date(order.closedAt ?? order.createdAt).getTime()
  return now - paidAt <= MOVE_TO_CUSTOMER_WINDOW_DAYS * 24 * 60 * 60 * 1000
}
