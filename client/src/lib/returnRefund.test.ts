import { describe, expect, it } from 'vitest'
import { estimateReturnRefund } from './returnRefund'

const order = { subtotal: 10000, total: 10750, deliveryFee: 0 }

describe('estimateReturnRefund', () => {
  it('adds the share of VAT to the price', () => {
    expect(estimateReturnRefund(order, [{ unitPrice: 3000, amount: 6000, quantity: 2, returning: 1 }])).toBe(3225)
  })

  it('uses the stored line amount when the whole line comes back', () => {
    expect(estimateReturnRefund(order, [{ unitPrice: 3000, amount: 6000, quantity: 2, returning: 2 }])).toBe(6450)
  })

  it('takes a discount into account and never refunds delivery', () => {
    const discounted = { subtotal: 10000, total: 9675 + 500, deliveryFee: 500 }
    expect(estimateReturnRefund(discounted, [{ unitPrice: 4000, amount: 4000, quantity: 1, returning: 1 }])).toBe(3870)
  })
})
