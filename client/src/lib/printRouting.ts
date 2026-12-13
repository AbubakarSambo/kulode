import type { Printer } from '@/api/printers'

type RoutedItem = { id: string; name: string; isAvailable?: boolean; categories: { id: string; name: string }[] }

/**
 * Menu items that print at no kitchen or bar printer, by the same rule the API uses when it
 * sends dockets (api/src/modules/printers/printing.service.ts): only active printers that print
 * dockets count; a printer with no categories prints everything; otherwise an item prints where
 * one of its categories is linked. A business with no docket printer gets an empty list: it
 * doesn't print dockets at all, so there is nothing to warn about.
 */
export function unprintedMenuItems<T extends RoutedItem>(printers: Printer[], items: T[]): T[] {
  const docketPrinters = printers.filter((p) => p.isActive && p.printsDockets)
  if (docketPrinters.length === 0) return []
  if (docketPrinters.some((p) => p.categories.length === 0)) return []
  const routed = new Set(docketPrinters.flatMap((p) => p.categories.map((c) => c.categoryId)))
  return items.filter((item) => item.isAvailable !== false && !item.categories.some((c) => routed.has(c.id)))
}

/** The categories (by id) holding the unprinted items: linking any of them to a printer fixes it. */
export function categoriesNeedingPrinter(unprinted: RoutedItem[]) {
  const byId = new Map<string, { id: string; name: string; itemCount: number }>()
  for (const item of unprinted) {
    for (const c of item.categories) {
      const entry = byId.get(c.id) ?? { id: c.id, name: c.name, itemCount: 0 }
      entry.itemCount += 1
      byId.set(c.id, entry)
    }
  }
  return [...byId.values()].sort((a, b) => b.itemCount - a.itemCount || a.name.localeCompare(b.name))
}
