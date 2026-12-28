import { describe, it, expect } from 'vitest'
import { formatBillTotal, formatItemPrice, formatLineAmount, parseMenuPrice, usdTotal } from './usd'

describe('dollar items', () => {
  it('totals only the dollar lines, whether prices arrive as numbers or strings', () => {
    expect(usdTotal([{ quantity: 2, usdUnitPrice: '20.00' }, { quantity: '1', usdUnitPrice: 0.5 }, { quantity: 3 }, { quantity: 1, usdUnitPrice: null }])).toBe(40.5)
  })

  it('shows each price, line and bill in its own currency', () => {
    expect(formatItemPrice(0, '20')).toBe('$20')
    expect(formatItemPrice(2500, null)).toBe('₦2,500')
    expect(formatLineAmount({ amount: 0, quantity: 2, usdUnitPrice: 20.25 })).toBe('$40.50')
    expect(formatBillTotal(5000, 0)).toBe('₦5,000')
    expect(formatBillTotal(0, 20)).toBe('$20')
    expect(formatBillTotal(5000, 20)).toBe('₦5,000 + $20')
  })

  it('never imports a dollar price as naira', () => {
    expect(parseMenuPrice('$20')).toEqual({ price: 0, usdPrice: 20 })
    expect(parseMenuPrice('20 USD')).toEqual({ price: 0, usdPrice: 20 })
    expect(parseMenuPrice('₦1,200.00')).toEqual({ price: 1200 })
    expect(() => parseMenuPrice('free')).toThrow('Invalid price')
  })
})
