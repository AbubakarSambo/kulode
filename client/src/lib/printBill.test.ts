import { afterEach, describe, expect, it } from 'vitest'
import { isReceiptSettled, printBill } from './printBill'
import type { ReceiptData } from '@/api/orders'

const payment = { amount: 5000, paymentMethod: 'Cash', paymentDate: '2026-11-11T12:00:00.000Z' }

describe('isReceiptSettled', () => {
  it('is settled once a payment exists', () => {
    expect(isReceiptSettled({ payments: [payment], total: 5000, closedAt: null })).toBe(true)
  })

  it('is not settled for a bill nobody has paid yet', () => {
    expect(isReceiptSettled({ payments: [], total: 5000, closedAt: null })).toBe(false)
  })

  it('is settled for a closed order that came to nothing, which has no payment', () => {
    expect(isReceiptSettled({ payments: [], total: 0, closedAt: '2026-11-11T12:20:00.000Z' })).toBe(true)
  })

  it('is not settled for a zero-total order that is still open', () => {
    expect(isReceiptSettled({ payments: [], total: 0, closedAt: null })).toBe(false)
  })

  it('is not settled for a closed order that still owes money and has no payment', () => {
    expect(isReceiptSettled({ payments: [], total: 5000, closedAt: '2026-11-11T12:20:00.000Z' })).toBe(false)
  })
})

describe('printBill closing message', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  const html = (receiptFooterMessage?: string, items: unknown[] = []) => {
    document.body.innerHTML = ''
    printBill({
      receiptNumber: 'ORD-1',
      createdAt: '2026-11-11T12:00:00.000Z',
      source: 'DINE_IN',
      items,
      payments: [],
      subtotal: 0,
      total: 0,
      amountPaid: 0,
      discountAmount: 0,
      organization: { name: 'The Courtyard', currency: 'NGN', receiptFooterMessage },
    } as unknown as ReceiptData)
    return document.querySelector('iframe')!.contentDocument!.body.innerHTML
  }

  it('prints the default until the business sets its own', () => {
    expect(html()).toContain('Thank you for dining with us!')
    expect(html('   ')).toContain('Thank you for dining with us!')
  })

  it('prints the business message, escaped', () => {
    const out = html('See you <soon>')
    expect(out).toContain('See you &lt;soon&gt;')
    expect(out).not.toContain('Thank you for dining with us!')
  })

  it('prints a dollar total only when something is priced in dollars', () => {
    expect(html(undefined, [{ name: 'Lounge Pass', quantity: 2, unitPrice: 0, amount: 0, usdUnitPrice: 20 }])).toMatch(/US dollar total.*\$40/)
    expect(html(undefined, [{ name: 'Juice', quantity: 1, unitPrice: 0, amount: 0 }])).not.toContain('US dollar')
  })
})
