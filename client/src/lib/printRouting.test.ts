import { describe, it, expect } from 'vitest'
import { unprintedMenuItems, categoriesNeedingPrinter } from './printRouting'
import type { Printer } from '@/api/printers'

const printer = (over: Partial<Printer> = {}): Printer =>
  ({ id: 'p', name: 'KITCHEN', isActive: true, printsDockets: true, printsBills: false, categories: [], ...over }) as Printer
const linked = (...ids: string[]) => ids.map((id) => ({ categoryId: id, category: { id, name: id } }))
const item = (name: string, ...cats: string[]) => ({ id: name, name, isAvailable: true, categories: cats.map((c) => ({ id: c, name: c })) })

const menu = [item('Jerk Chicken', 'sunday-jerk', 'sunday'), item('Ram Skewer', 'sunday-suya', 'sunday'), item('Mojito', 'cocktails'), item('Fee')]

describe('unprintedMenuItems', () => {
  it('lists items none of whose categories is linked to a docket printer', () => {
    const printers = [printer({ categories: linked('sunday-jerk') }), printer({ name: 'BAR', categories: linked('cocktails') })]
    expect(unprintedMenuItems(printers, menu).map((i) => i.name)).toEqual(['Ram Skewer', 'Fee'])
  })

  it('warns about nothing when a printer has no categories, since it prints everything', () => {
    expect(unprintedMenuItems([printer({ categories: linked('cocktails') }), printer()], menu)).toEqual([])
  })

  it('warns about nothing when the business has no docket printer', () => {
    expect(unprintedMenuItems([printer({ printsDockets: false, categories: linked('x') })], menu)).toEqual([])
    expect(unprintedMenuItems([], menu)).toEqual([])
  })

  it('ignores inactive printers and unavailable items', () => {
    const printers = [printer({ categories: linked('cocktails') }), printer({ isActive: false, categories: linked('sunday-suya') })]
    const items = [...menu.slice(0, 3), { ...item('Old dish'), isAvailable: false }]
    expect(unprintedMenuItems(printers, items).map((i) => i.name)).toEqual(['Jerk Chicken', 'Ram Skewer'])
  })
})

describe('categoriesNeedingPrinter', () => {
  it('counts the unprinted items in each category, most first', () => {
    expect(categoriesNeedingPrinter([item('A', 'sunday', 'suya'), item('B', 'sunday')])).toEqual([
      { id: 'sunday', name: 'sunday', itemCount: 2 },
      { id: 'suya', name: 'suya', itemCount: 1 },
    ])
  })
})
