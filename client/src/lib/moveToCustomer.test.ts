import { describe, it, expect } from 'vitest'
import { moveToCustomerAmount, withinMoveWindow } from './moveToCustomer'

const tab = { subtotal: 1909500, vatAmount: 143212.5, entertainmentTaxAmount: 0, serviceChargeAmount: 47737.5 }

describe('moveToCustomerAmount', () => {
  it('adds the moved items’ share of VAT and service charge', () => {
    expect(moveToCustomerAmount(tab, 950000)).toBe(1045000)
  })
  it('is zero when nothing is picked', () => {
    expect(moveToCustomerAmount(tab, 0)).toBe(0)
  })
})

describe('withinMoveWindow', () => {
  const now = Date.parse('2026-12-31T12:00:00Z')
  it('allows an order paid 30 days ago', () => {
    expect(withinMoveWindow({ closedAt: '2026-12-01T13:00:00Z', createdAt: '2026-12-01T12:00:00Z' }, now)).toBe(true)
  })
  it('refuses an order paid 31 days ago', () => {
    expect(withinMoveWindow({ closedAt: '2026-11-30T11:00:00Z', createdAt: '2026-11-30T10:00:00Z' }, now)).toBe(false)
  })
})
