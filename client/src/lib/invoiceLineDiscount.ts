import { formatCurrency } from '@/lib/utils'

type DiscountedLine = { discountType?: string | null; discountValue?: number | string | null; discountAmount?: number | string | null }

/** "-₦600.00 (10%)" for a % discount, "-₦500.00" for a fixed one, '' when the line has none. Same as the PDF. */
export function lineDiscountLabel(line: DiscountedLine): string {
  const amount = Number(line.discountAmount) || 0
  if (amount <= 0) return ''
  return `-${formatCurrency(amount)}${line.discountType === 'PERCENTAGE' ? ` (${Number(line.discountValue)}%)` : ''}`
}

/** Whether to show a Discount column: only when at least one line has a discount. */
export function hasLineDiscounts(lines: DiscountedLine[] | undefined): boolean {
  return (lines ?? []).some((line) => (Number(line.discountAmount) || 0) > 0)
}
