import { useMemo, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Minus, Plus } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { Button, Input, Label, SearchableSelect } from '@/components/ui'
import { ordersApi, walletApi } from '@/api'
import { moveToCustomerAmount } from '@/lib/moveToCustomer'
import { cn, formatCurrency } from '@/lib/utils'
import { formatItemPrice } from '@/lib/usd'
import type { Order } from '@/types'

interface Props {
  order: Order
  isOpen: boolean
  onClose: () => void
  customerOptions: { id: string; label: string }[]
  onCustomerSearch: (search: string) => void
  onMoved: (newOrder: Order) => void
}

/**
 * "That drink was his, not mine": moves some items of a paid wallet order onto another
 * customer's account. The first customer is refunded those items (with their share of tax and
 * service charge) and the second is charged the same, on the day the sale happened.
 */
export function MoveItemsToCustomerModal({ order, isOpen, onClose, customerOptions, onCustomerSearch, onMoved }: Props) {
  // itemId -> how many to move; absent means not selected.
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [toCustomerId, setToCustomerId] = useState('')
  const [reason, setReason] = useState('')

  const lines = order.items.filter((i) => Number(i.quantity) > 0 && Number(i.amount) > 0 && !i.loyaltyRewardId)
  const movedSubtotal = useMemo(
    () =>
      lines.reduce((sum, item) => {
        const qty = picked[item.id]
        if (!qty) return sum
        return sum + (qty >= Number(item.quantity) ? Number(item.amount) : Number(item.unitPrice) * qty)
      }, 0),
    [lines, picked],
  )
  const amount = moveToCustomerAmount(order, movedSubtotal)
  const movesEverything = lines.length > 0 && lines.every((i) => picked[i.id] >= Number(i.quantity))
  const options = customerOptions.filter((c) => c.id !== order.customerId)
  const toName = options.find((c) => c.id === toCustomerId)?.label

  const { data: toBalance } = useQuery({
    queryKey: ['wallet-balance', toCustomerId],
    queryFn: () => walletApi.getBalance(toCustomerId),
    enabled: isOpen && !!toCustomerId,
  })

  const move = useMutation({
    mutationFn: () =>
      ordersApi.moveItemsToCustomer(order.id, {
        items: Object.entries(picked).map(([itemId, quantity]) => {
          const item = lines.find((i) => i.id === itemId)!
          return quantity >= Number(item.quantity) ? { itemId } : { itemId, quantity }
        }),
        toCustomerId,
        reason: reason.trim(),
      }),
    onSuccess: (newOrder) => {
      toast.success(`Moved ${formatCurrency(amount)} to ${newOrder.customer?.name ?? 'the customer'}`)
      setPicked({})
      setToCustomerId('')
      setReason('')
      onMoved(newOrder)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Could not move the items')
    },
  })

  const setQty = (itemId: string, qty: number) =>
    setPicked((current) => {
      const next = { ...current }
      if (qty <= 0) delete next[itemId]
      else next[itemId] = qty
      return next
    })

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Move Items to Another Customer">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Pick what <span className="font-medium text-foreground">{order.customer?.name}</span> shouldn't have been
          charged for. They'll get it back in their wallet, and the customer you choose will be charged instead. The
          sale stays on the day it happened.
        </p>

        <div className="divide-y divide-border rounded-xl border border-border">
          {lines.map((item) => {
            const full = Number(item.quantity)
            const qty = picked[item.id] ?? 0
            return (
              <div key={item.id} className="flex items-center gap-3 p-3">
                <input
                  type="checkbox"
                  aria-label={`Move ${item.itemName}`}
                  className="h-4 w-4 accent-primary"
                  checked={qty > 0}
                  onChange={(e) => setQty(item.id, e.target.checked ? full : 0)}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{item.itemName}</p>
                  <p className="text-xs text-muted-foreground">
                    {full} × {formatItemPrice(Number(item.unitPrice), item.usdUnitPrice)}
                  </p>
                </div>
                {full > 1 && qty > 0 && Number.isInteger(full) ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`One fewer ${item.itemName}`}
                      onClick={() => setQty(item.id, qty - 1)}
                      className="rounded-lg border border-border p-1 text-foreground hover:bg-muted"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center text-sm font-semibold">{qty}</span>
                    <button
                      type="button"
                      aria-label={`One more ${item.itemName}`}
                      disabled={qty >= full}
                      onClick={() => setQty(item.id, qty + 1)}
                      className="rounded-lg border border-border p-1 text-foreground hover:bg-muted disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>

        <div>
          <Label>Move to</Label>
          <SearchableSelect
            options={options}
            value={toCustomerId}
            onChange={setToCustomerId}
            onSearchChange={onCustomerSearch}
            placeholder="Search customers"
          />
          {toCustomerId && (
            <p className="mt-1 text-sm">
              Wallet balance:{' '}
              <span className={cn('font-semibold', (toBalance?.balance ?? 0) < 0 ? 'text-destructive' : 'text-foreground')}>
                {toBalance ? formatCurrency(toBalance.balance) : '—'}
              </span>
            </p>
          )}
        </div>

        <div>
          <Label>Reason (required)</Label>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. His bottle, put on the wrong tab" />
        </div>

        {amount > 0 && (
          <div className="rounded-xl bg-muted p-3 text-sm">
            {movesEverything ? (
              <p className="text-destructive">That's everything on the order. Use Reassign payment instead.</p>
            ) : (
              <p>
                <span className="font-semibold">{formatCurrency(amount)}</span> goes back to {order.customer?.name}
                {toName ? (
                  <>
                    {' '}and is charged to <span className="font-semibold">{toName}</span>
                  </>
                ) : null}
                <span className="text-muted-foreground"> (includes tax and service charge)</span>.
              </p>
            )}
          </div>
        )}

        <Button
          className="w-full"
          isLoading={move.isPending}
          disabled={amount <= 0 || movesEverything || !toCustomerId || !reason.trim()}
          onClick={() => move.mutate()}
        >
          Move {amount > 0 ? formatCurrency(amount) : 'items'}
        </Button>
      </div>
    </Modal>
  )
}
