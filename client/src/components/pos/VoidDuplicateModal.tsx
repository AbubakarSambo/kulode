import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Modal } from '@/components/shared/Modal'
import { Button, Input, Label } from '@/components/ui'
import { ordersApi } from '@/api'
import { cn, formatCurrency, formatDateTime } from '@/lib/utils'
import type { Order } from '@/types'

interface Props {
  order: Order
  isOpen: boolean
  onClose: () => void
  onVoided: () => void
}

/**
 * The same sale was entered and paid twice: voids this entry against the one that stands. The
 * server only offers paid orders with the same total, entered within a day of this one.
 */
export function VoidDuplicateModal({ order, isOpen, onClose, onVoided }: Props) {
  const [originalId, setOriginalId] = useState('')
  const [reason, setReason] = useState('')

  const { data, isLoading, isError } = useQuery({
    queryKey: ['duplicate-candidates', order.id],
    queryFn: () => ordersApi.duplicateCandidates(order.id),
    enabled: isOpen,
  })

  const voidDuplicate = useMutation({
    mutationFn: () => ordersApi.voidDuplicate(order.id, { originalOrderId: originalId, reason: reason.trim() }),
    onSuccess: () => {
      toast.success('Order voided as a duplicate')
      setOriginalId('')
      setReason('')
      onVoided()
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Could not void the order')
    },
  })

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Void as Duplicate">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Use this only when this sale was entered twice and the money came in once. This order (
          {formatCurrency(Number(order.total))}) is voided and its payment is removed from your sales and cash-up
          figures. It can't be undone. If the customer really paid twice, refund them instead.
        </p>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Looking for the other order…</p>
        ) : isError ? (
          <p className="text-sm text-destructive">Couldn't look for the other order. Close this and try again.</p>
        ) : data?.blocked ? (
          <p className="text-sm text-destructive">{data.blocked}</p>
        ) : !data?.orders.length ? (
          <p className="text-sm text-destructive">
            No other paid order has the same total within 24 hours of this one, so there's nothing it duplicates.
          </p>
        ) : (
          <>
            <div>
              <Label>Which order is the real one?</Label>
              <div role="radiogroup" className="mt-1 divide-y divide-border rounded-xl border border-border">
                {data.orders.map((o) => (
                  <label key={o.id} className={cn('flex cursor-pointer gap-3 p-3', originalId === o.id && 'bg-primary/5')}>
                    <input
                      type="radio"
                      name="original-order"
                      className="mt-0.5 h-4 w-4 accent-primary"
                      checked={originalId === o.id}
                      onChange={() => setOriginalId(o.id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-foreground">
                        #{o.id.slice(0, 8).toUpperCase()} · {o.tableName ?? o.source} · {formatDateTime(o.createdAt)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {[o.staffName, o.paymentMethods.join(', ').replace(/_/g, ' ')].filter(Boolean).join(' · ')}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <Label>Reason (required)</Label>
              <Input
                value={reason}
                maxLength={200}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Two of us entered the same table's bill"
              />
            </div>

            <Button
              className="w-full"
              variant="destructive"
              isLoading={voidDuplicate.isPending}
              disabled={!originalId || !reason.trim()}
              onClick={() => voidDuplicate.mutate()}
            >
              Void this order
            </Button>
          </>
        )}
      </div>
    </Modal>
  )
}
