import { describe, it, expect } from 'vitest'
import * as client from './invoiceTotals'
// The API's copy is the source of truth — this import is what makes drift a test failure.
import * as api from '../../../api/src/modules/invoices/invoice-totals'

const cases: Array<[client.LineInput[], { type?: string; value?: number }, number]> = [
  [[{ quantity: 3, unitPrice: 2000, discountType: 'FIXED', discountValue: 500 }, { quantity: 1, unitPrice: 4500 }], { type: 'PERCENTAGE', value: 10 }, 7.5],
  [[{ quantity: 1, unitPrice: 1000, discountType: 'FIXED', discountValue: 5000 }], { type: 'FIXED', value: 50 }, 0],
  [[{ quantity: 3, unitPrice: 333.33, discountType: 'PERCENTAGE', discountValue: 12.5 }], { type: 'FIXED', value: 99999 }, 7.5],
  [[{ quantity: 2, unitPrice: 15000 }], { type: 'PERCENTAGE', value: 120 }, 7.5],
  [[{ quantity: 0.5, unitPrice: 0 }], {}, 0],
]

describe('invoice totals mirror the API', () => {
  it.each(cases)('agrees with the API on %j', (lines, discount, tax) => {
    expect(client.invoiceTotals(lines, discount, tax)).toEqual(api.invoiceTotals(lines, discount, tax))
  })
})
