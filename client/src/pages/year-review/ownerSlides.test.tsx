import { describe, it, expect } from 'vitest'
import type { OwnerReview } from '@/api'
import { buildOwnerSlides, changeLine } from './ownerSlides'

const review = (o: Partial<OwnerReview> = {}): OwnerReview => ({
  year: 2026,
  startedOn: null,
  totals: { orders: 1200, sales: 48_000_000, averageOrder: 40_000 },
  previous: { orders: 1000, sales: 40_000_000 },
  bestMonth: { month: 12, name: 'December', orders: 300, sales: 15_000_000 },
  topWeekday: { name: 'Friday', orders: 260 },
  peakHour: 20,
  biggestDay: { day: '2026-12-25', orders: 60, sales: 3_000_000 },
  topMeal: { name: 'Jollof Rice', quantity: 540 },
  topDrink: { name: 'Chapman', quantity: 310 },
  topItems: [{ name: 'Jollof Rice', quantity: 540 }, { name: 'Chapman', quantity: 310 }, { name: 'Suya', quantity: 200 }],
  riser: { name: 'Suya', from: 80, to: 200 },
  customers: { identified: 400, newThisYear: 120, regulars: 90, topRegulars: [{ name: 'Ada Obi', visits: 31 }] },
  team: [{ name: 'Chidi', orders: 500 }, { name: 'Amaka', orders: 300 }],
  ...o,
})
const build = (r: OwnerReview, includeSales = false) => buildOwnerSlides(r, { restaurant: 'The Courtyard', includeSales })

describe('changeLine', () => {
  it('says up, down or the same, and nothing without a last year', () => {
    expect(changeLine(1200, 1000, 2026)).toBe('Up 20% on 2025')
    expect(changeLine(800, 1000, 2026)).toBe('Down 20% on 2025')
    expect(changeLine(1000, 1000, 2026)).toBe('Same as 2025')
    expect(changeLine(1000, undefined, 2026)).toBeNull()
    expect(changeLine(1000, 0, 2026)).toBeNull()
  })
})

describe('buildOwnerSlides', () => {
  it('tells the whole story in order', () => {
    expect(build(review()).map((s) => s.key)).toEqual([
      'intro', 'orders', 'sales', 'month', 'weekday', 'bigday', 'meal', 'drink', 'top', 'riser', 'guests', 'topguests', 'team', 'outro',
    ])
  })

  it('skips cards it has nothing for', () => {
    const keys = build(review({ riser: null, topDrink: null, biggestDay: null, topItems: [], team: [], customers: { identified: 0, newThisYear: 0, regulars: 0, topRegulars: [] } })).map((s) => s.key)
    expect(keys).toEqual(['intro', 'orders', 'sales', 'month', 'weekday', 'meal', 'outro'])
  })

  it('cannot share the intro or thank-you card', () => {
    const slides = build(review())
    expect(slides.find((s) => s.key === 'intro')!.share).toBeUndefined()
    expect(slides.find((s) => s.key === 'outro')!.share).toBeUndefined()
  })

  it('never puts guests or team members in a picture', () => {
    const slides = build(review(), true)
    expect(slides.find((s) => s.key === 'topguests')!.share).toBeUndefined()
    expect(slides.find((s) => s.key === 'team')!.share).toBeUndefined()
    const everything = JSON.stringify(slides.map((s) => s.share ?? null))
    expect(everything).not.toMatch(/Ada Obi|Chidi|Amaka/)
  })

  it('leaves sales out of pictures unless the owner switches it on', () => {
    const off = build(review(), false)
    expect(off.find((s) => s.key === 'sales')!.share).toBeUndefined()
    expect(JSON.stringify(off.map((s) => s.share ?? null))).not.toMatch(/₦|in sales/)

    const on = build(review(), true)
    expect(on.find((s) => s.key === 'sales')!.share?.big).toMatch(/₦48/)
    expect(on.find((s) => s.key === 'month')!.share?.sub).toMatch(/in sales/)
  })

  it('compares with last year in the headline picture', () => {
    expect(build(review()).find((s) => s.key === 'orders')!.share).toMatchObject({ big: '1,200', sub: 'Up 20% on 2025' })
  })
})
