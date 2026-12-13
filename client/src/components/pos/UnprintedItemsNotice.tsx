import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { categoriesNeedingPrinter } from '@/lib/printRouting'

interface Props {
  /** Items that print at no kitchen or bar printer (see unprintedMenuItems). */
  items: { id: string; name: string; categories: { id: string; name: string }[] }[]
  /** On the menu screen, point to where the fix is made. */
  showPrintersLink?: boolean
}

/**
 * Warns that some menu items print nowhere: none of their categories is linked to a kitchen or
 * bar printer, so an order for them never reaches the kitchen, and nothing else says so.
 */
export function UnprintedItemsNotice({ items, showPrintersLink }: Props) {
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  const categories = categoriesNeedingPrinter(items)
  const noCategory = items.filter((i) => i.categories.length === 0)

  return (
    <div role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
        <span className="font-semibold text-foreground">
          {items.length} menu item{items.length === 1 ? " doesn't" : "s don't"} print anywhere
        </span>
        <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-medium text-primary hover:underline">
          {open ? 'Hide items' : 'Show items'}
        </button>
        {showPrintersLink && (
          <Link to="/settings/printers" className="ml-auto text-xs font-medium text-primary hover:underline">
            Fix in Printers →
          </Link>
        )}
      </div>
      <p className="mt-1 text-muted-foreground">
        Orders for {items.length === 1 ? 'it' : 'them'} won't print in the kitchen or at the bar, because no printer is set to
        print {items.length === 1 ? 'its category' : 'their categories'}. In Printers, press <strong>Manage routing</strong> on the
        right printer and tick {categories.length === 1 ? 'this category' : 'the right category'}{categories.length > 0 ? ':' : '.'}
      </p>
      {categories.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {categories.map((c) => (
            <span key={c.id} className="rounded-full bg-background px-3 py-1 text-xs font-medium text-foreground ring-1 ring-border">
              {c.name} <span className="text-muted-foreground">· {c.itemCount}</span>
            </span>
          ))}
        </div>
      )}
      {noCategory.length > 0 && (
        <p className="mt-2 text-muted-foreground">
          {noCategory.length} item{noCategory.length === 1 ? ' has' : 's have'} no category at all; give{' '}
          {noCategory.length === 1 ? 'it' : 'them'} one first.
        </p>
      )}
      {open && (
        <ul className="mt-3 grid gap-x-6 gap-y-1 text-foreground sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.id} className="truncate">
              {item.name}
              <span className="text-muted-foreground"> · {item.categories.map((c) => c.name).join(', ') || 'no category'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
