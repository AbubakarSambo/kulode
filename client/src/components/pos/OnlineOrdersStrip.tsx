import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ShoppingBag } from 'lucide-react'
import { onlineOrderDeskApi } from '@/api/onlineOrdering'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { cn } from '@/lib/utils'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// How staff notice an online order, and the way into the page that handles them. Nothing shows, and
// nothing keeps polling, for a restaurant that doesn't take orders online.
export function OnlineOrdersStrip() {
  const user = useAuthStore((state) => state.user)
  const allowed = can(user, 'ONLINE_ORDERS_HANDLE')
  const { data } = useQuery({
    queryKey: ['online-orders', 'summary', user?.organizationId],
    queryFn: onlineOrderDeskApi.summary,
    enabled: allowed,
    refetchInterval: (query) => {
      const d = query.state.data
      return d && (d.enabled || d.waiting + d.inProgress + d.refunds > 0) ? 20_000 : false
    },
  })

  if (!allowed || !data || !(data.enabled || data.waiting + data.inProgress + data.refunds > 0)) return null

  const parts = [
    data.waiting > 0 && `${count(data.waiting, 'order', 'orders')} to accept`,
    data.inProgress > 0 && `${data.inProgress} in progress`,
    data.refunds > 0 && `${count(data.refunds, 'refund', 'refunds')} pending`,
  ].filter(Boolean)

  return (
    <Link
      to="/pos/online-orders"
      className={cn(
        'flex shrink-0 items-center justify-center gap-2 px-4 py-2 text-sm font-medium',
        data.waiting > 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
      )}
    >
      <ShoppingBag className="h-4 w-4" />
      Online orders{parts.length > 0 && `: ${parts.join(' · ')}`}
    </Link>
  )
}
