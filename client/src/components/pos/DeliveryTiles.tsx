import type { DeliveryArea } from '@/api/deliveryAreas'
import { cn, formatCurrency } from '@/lib/utils'

/** Areas shown as tiles beside the dishes, so adding delivery is the same single tap. */
export function DeliveryTiles({ areas, selectedId, onToggle, className }: {
  areas: DeliveryArea[]
  selectedId?: string
  onToggle: (area: DeliveryArea) => void
  className?: string
}) {
  return (
    <>
      {areas.map((area) => (
        <button
          key={area.id}
          type="button"
          aria-pressed={area.id === selectedId}
          onClick={() => onToggle(area)}
          className={cn('cursor-pointer border bg-card text-left active:scale-95', area.id === selectedId ? 'border-primary ring-2 ring-primary' : 'border-border', className)}
        >
          <div className="text-sm font-semibold text-foreground">{area.name} delivery</div>
          <div className="mt-1 text-sm font-bold text-primary">{formatCurrency(area.price)}</div>
        </button>
      ))}
    </>
  )
}
