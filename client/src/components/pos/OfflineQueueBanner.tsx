import { useQuery } from '@tanstack/react-query'
import { WifiOff, AlertTriangle } from 'lucide-react'
import { ordersApi } from '@/api/orders'
import { tablesApi } from '@/api/tables'
import { useOfflineQueue } from '@/hooks/useOfflineQueue'
import {
  discardFailedAction,
  getQueuedActionSubject,
  retryFailedAction,
  type QueuedAction,
} from '@/lib/offlineOrderQueue'
import { formatCurrency, formatDateTime } from '@/lib/utils'

const ACTION_LABEL: Record<QueuedAction['type'], string> = {
  CREATE_ORDER: 'order',
  ADD_ITEMS: 'item addition',
  CLOSE_ORDER: 'order close',
}

/**
 * The banner sits above whatever screen is open, so a failure has to say which order it is about.
 * Looked up when shown rather than saved with the action, so failures already on a till are named too.
 */
function FailedSubject({ entry }: { entry: QueuedAction }) {
  const { data: subject } = useQuery({
    queryKey: ['offline-queue-subject', entry.id],
    queryFn: () => getQueuedActionSubject(entry),
  })
  const { data: order } = useQuery({
    queryKey: ['order', subject?.orderId],
    queryFn: () => ordersApi.get(subject!.orderId!),
    enabled: !!subject?.orderId,
    retry: false,
  })
  const { data: tables } = useQuery({
    queryKey: ['offline-queue-tables'],
    queryFn: tablesApi.list,
    enabled: !!subject?.tableId,
  })

  const tableName = order?.table?.name ?? tables?.find((t) => t.id === subject?.tableId)?.name
  const details = [
    tableName ? `Table ${tableName}` : order?.source,
    order ? formatCurrency(Number(order.total)) : subject?.itemCount && `${subject.itemCount} item${subject.itemCount === 1 ? '' : 's'}`,
    `saved ${formatDateTime(entry.createdAt)}`,
  ].filter(Boolean)

  return <>({details.join(' · ')})</>
}

export function OfflineQueueBanner() {
  const { pending, failed } = useOfflineQueue()

  if (pending.length === 0 && failed.length === 0) return null

  return (
    <div className="flex flex-col gap-1 border-b border-warning/40 bg-warning/20 px-4 py-2 text-xs font-medium text-warning-foreground">
      {pending.length > 0 && (
        <div className="flex items-center gap-2">
          <WifiOff className="h-3.5 w-3.5" />
          <span>
            {pending.length} action{pending.length > 1 ? 's' : ''} waiting to sync — will send automatically once
            you're back online.
          </span>
        </div>
      )}
      {failed.map((entry) => (
        <div key={entry.id} className="flex items-center gap-2 text-destructive">
          <AlertTriangle className="h-3.5 w-3.5" />
          <span className="flex-1">
            {ACTION_LABEL[entry.type]} <FailedSubject entry={entry} /> failed to sync: {entry.errorMessage}
          </span>
          <button className="underline" onClick={() => retryFailedAction(entry.id)}>Retry</button>
          <button className="underline" onClick={() => discardFailedAction(entry.id)}>Discard</button>
        </div>
      ))}
    </div>
  )
}
