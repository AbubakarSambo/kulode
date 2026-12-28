import { formatCurrency } from '@/lib/utils'

// Some menu items are priced in US dollars (a lounge pass its issuer settles later). Their naira
// price is 0 and the dollars are shown beside the naira total, never converted or added to it.

type Usd = number | string | null | undefined
interface UsdLine {
  quantity: number | string
  usdUnitPrice?: Usd
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** "$20", or "$20.50" when there are cents. */
export function formatUsd(amount: number): string {
  const digits = Number.isInteger(amount) ? 0 : 2
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export const usdTotal = (lines: UsdLine[]): number =>
  round2(lines.reduce((sum, l) => sum + (l.usdUnitPrice == null ? 0 : round2(Number(l.usdUnitPrice) * Number(l.quantity))), 0))

/** A price in the item's own currency. */
export const formatItemPrice = (price: number, usdPrice: Usd): string =>
  usdPrice == null ? formatCurrency(price) : formatUsd(Number(usdPrice))

/** What an order line comes to, in the line's own currency. */
export const formatLineAmount = (line: UsdLine & { amount: number }): string =>
  line.usdUnitPrice == null ? formatCurrency(line.amount) : formatUsd(usdTotal([line]))

/** A bill total on one line: "₦5,000", "$20" or "₦5,000 + $20". */
export function formatBillTotal(naira: number, usd: number): string {
  if (usd <= 0) return formatCurrency(naira)
  return Number(naira) === 0 ? formatUsd(usd) : `${formatCurrency(naira)} + ${formatUsd(usd)}`
}

/** Reads a typed or imported price. "$20", "USD 20" and "20 USD" are dollars; anything else is naira. */
export function parseMenuPrice(raw: string): { price: number; usdPrice?: number } {
  const cleaned = raw.replace(/[^0-9.-]/g, '')
  const value = Number(cleaned)
  if (cleaned === '' || Number.isNaN(value)) throw new Error(`Invalid price "${raw}"`)
  return /\$|usd/i.test(raw) ? { price: 0, usdPrice: value } : { price: value }
}
