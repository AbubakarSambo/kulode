import { describe, expect, it } from 'vitest'
import { previewDiscountToTotal } from './discountToTotal'

const bill = { subtotal: 1627900, total: 1790690, taxAmount: 122092.5, serviceChargeAmount: 40697.5, deliveryFee: 0 }

describe('previewDiscountToTotal', () => {
  it('works out the pre-tax discount that lands on a flat total', () => {
    const p = previewDiscountToTotal(bill, 1500000)
    expect(p?.discount).toBeCloseTo(264263.64, 2)
    expect(p?.charges).toBeCloseTo(136363.64, 2)
  })

  it('reads the rate from an order that already has a discount', () => {
    const discounted = { subtotal: 1627900, total: 1498640, taxAmount: 102180, serviceChargeAmount: 34060, deliveryFee: 0 }
    expect(previewDiscountToTotal(discounted, 1500000)?.discount).toBeCloseTo(264263.64, 2)
  })

  it('keeps delivery out of the discount', () => {
    const withFee = { subtotal: 10000, total: 13750 + 0, taxAmount: 750, serviceChargeAmount: 0, deliveryFee: 3000 }
    expect(previewDiscountToTotal(withFee, 9000)?.discount).toBeCloseTo(10000 - 6000 / 1.075, 2)
  })

  it('works when the amounts arrive as text, as the API sends them', () => {
    const fromApi = {
      subtotal: '1627900',
      total: '1790690',
      taxAmount: '122092.5',
      serviceChargeAmount: '40697.5',
      deliveryFee: '0',
    } as unknown as typeof bill
    expect(previewDiscountToTotal(fromApi, 1500000)).toEqual(previewDiscountToTotal(bill, 1500000))
  })

  it('has no preview for a total at or above the bill, or blank', () => {
    expect(previewDiscountToTotal(bill, 1790690)).toBeNull()
    expect(previewDiscountToTotal(bill, 0)).toBeNull()
    expect(previewDiscountToTotal(bill, NaN)).toBeNull()
  })
})
