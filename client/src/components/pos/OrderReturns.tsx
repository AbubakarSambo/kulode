import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Minus, Plus, Printer, Undo2 } from 'lucide-react'
import { Modal } from '@/components/shared/Modal'
import { Button, Input, Label } from '@/components/ui'
import { ApproverPinField, APPROVER_PIN } from '@/components/pos/ApproverPinField'
import { ordersApi } from '@/api'
import { printReturnReceipt } from '@/lib/printReturnReceipt'
import { estimateReturnRefund } from '@/lib/returnRefund'
import { formatCurrency, formatPaymentMethod } from '@/lib/utils'
import type { Order } from '@/types'

interface Props {
  order: Order
  needsApproval: boolean
}

// Money that came in through a card machine, Paystack or a Moniepoint transfer can't be pushed
// back from here; the return is recorded and the business sends the money itself.
const MANUAL_REFUND = /^(PAYSTACK|CARD|MONIEPOINT_POS|MONIEPOINT_TRANSFER)$/

/** "Return items" on a paid retail sale: the button, the returns made so far, and the form. */
export function OrderReturns({ order, needsApproval }: Props) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [written, setWritten] = useState<Record<string, boolean>>({})
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState('CASH')
  const [pin, setPin] = useState('')

  const { data: returns = [] } = useQuery({
    queryKey: ['order-returns', order.id],
    queryFn: () => ordersApi.listReturns(order.id),
  })

  const returnedBefore = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of returns) for (const l of r.lines) map.set(l.orderItemId, (map.get(l.orderItemId) ?? 0) + l.quantity)
    return map
  }, [returns])

  const lines = order.items
    .filter((i) => Number(i.quantity) > 0 && !i.loyaltyRewardId)
    .map((i) => ({ item: i, left: Number(i.quantity) - (returnedBefore.get(i.id) ?? 0) }))
  const anythingLeft = lines.some((l) => l.left > 1e-9)

  const methods = useMemo(() => {
    const paidBy = new Set(order.payments.filter((p) => Number(p.amount) > 0).map((p) => p.paymentMethod))
    paidBy.add('CASH')
    paidBy.delete('WALLET')
    return [...paidBy]
  }, [order.payments])

  const estimate = estimateReturnRefund(
    order,
    lines
      .filter(({ item }) => picked[item.id] > 0)
      .map(({ item }) => ({
        unitPrice: Number(item.unitPrice),
        amount: Number(item.amount),
        quantity: Number(item.quantity),
        returning: picked[item.id],
      })),
  )

  const reset = () => {
    setPicked({})
    setWritten({})
    setReason('')
    setMethod('CASH')
    setPin('')
  }

  const submit = useMutation({
    mutationFn: () =>
      ordersApi.returnItems(order.id, {
        items: Object.entries(picked)
          .filter(([, quantity]) => quantity > 0)
          .map(([itemId, quantity]) => ({ itemId, quantity, restock: !written[itemId] })),
        reason: reason.trim(),
        refundMethod: method,
        ...(needsApproval && { approverPin: pin }),
      }),
    onSuccess: (result) => {
      toast.success(
        method === 'WALLET'
          ? `${formatCurrency(result.refundAmount)} added to the customer's wallet`
          : `Return recorded. Give back ${formatCurrency(result.refundAmount)}`,
      )
      reset()
      setOpen(false)
      queryClient.invalidateQueries({ queryKey: ['order-returns', order.id] })
      queryClient.invalidateQueries({ queryKey: ['order', order.id] })
      queryClient.invalidateQueries({ queryKey: ['inventory'] })
      queryClient.invalidateQueries({ queryKey: ['shifts'] })
      if (order.customerId) queryClient.invalidateQueries({ queryKey: ['wallet-balance', order.customerId] })
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Could not record the return')
    },
  })

  const setQty = (itemId: string, qty: number) =>
    setPicked((current) => {
      const next = { ...current }
      if (qty <= 0) delete next[itemId]
      else next[itemId] = qty
      return next
    })

  const count = Object.keys(picked).length
  const ready = count > 0 && reason.trim() !== '' && (!needsApproval || APPROVER_PIN.test(pin))

  return (
    <>
      {returns.length > 0 && (
        <div className="mt-3 rounded-xl border border-border p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Returns</p>
          <ul className="mt-2 space-y-2">
            {returns.map((r) => (
              <li key={r.id} className="text-sm">
                <p className="font-medium text-foreground">
                  {r.lines.map((l) => `${l.quantity} × ${l.itemName}${l.restocked ? '' : ' (written off)'}`).join(', ')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatCurrency(r.refundAmount)} back as{' '}
                  {r.refundMethod === 'WALLET' ? 'store credit' : formatPaymentMethod(r.refundMethod)} ·{' '}
                  {new Date(r.createdAt).toLocaleString()} · {r.reason}
                  {r.createdBy ? ` · ${r.createdBy}` : ''}
                  {r.approvedBy && r.approvedBy !== r.createdBy ? `, approved by ${r.approvedBy}` : ''}
                </p>
                <button
                  type="button"
                  onClick={() => printReturnReceipt(order.id, r.id).catch(() => toast.error('Could not print the return receipt'))}
                  className="mt-1 flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  <Printer className="h-3.5 w-3.5" /> Print return receipt
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {anythingLeft && (
        <div className="mt-3">
          <Button variant="outline" className="w-full" onClick={() => setOpen(true)}>
            <Undo2 className="mr-1.5 h-4 w-4" /> Return Items
          </Button>
        </div>
      )}

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Return Items">
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Pick what the customer is bringing back. The sale stays as it was; the return is recorded against it.
          </p>

          <div className="divide-y divide-border rounded-xl border border-border">
            {lines
              .filter((l) => l.left > 1e-9)
              .map(({ item, left }) => {
                const qty = picked[item.id] ?? 0
                return (
                  <div key={item.id} className="space-y-2 p-3">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        aria-label={`Return ${item.itemName}`}
                        className="h-4 w-4 accent-primary"
                        checked={qty > 0}
                        onChange={(e) => setQty(item.id, e.target.checked ? left : 0)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{item.itemName}</p>
                        <p className="text-xs text-muted-foreground">
                          {left} of {Number(item.quantity)} still returnable · {formatCurrency(Number(item.unitPrice))} each
                        </p>
                      </div>
                      {left > 1 && qty > 0 && Number.isInteger(left) && (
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
                            disabled={qty >= left}
                            onClick={() => setQty(item.id, qty + 1)}
                            className="rounded-lg border border-border p-1 text-foreground hover:bg-muted disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    {qty > 0 && item.inventoryItemId && (
                      <label className="ml-7 flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-primary"
                          checked={!!written[item.id]}
                          onChange={(e) => setWritten((w) => ({ ...w, [item.id]: e.target.checked }))}
                        />
                        Can't be resold (damaged, expired or opened). Write off instead of putting back on the shelf
                      </label>
                    )}
                  </div>
                )
              })}
          </div>

          <div>
            <Label>Give the money back as</Label>
            <div className="mt-1 space-y-1.5">
              {methods.map((m) => (
                <label key={m} className="flex items-center gap-2 text-sm text-foreground">
                  <input type="radio" name="refund-method" className="accent-primary" checked={method === m} onChange={() => setMethod(m)} />
                  {formatPaymentMethod(m)}
                </label>
              ))}
              {order.customerId && (
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input type="radio" name="refund-method" className="accent-primary" checked={method === 'WALLET'} onChange={() => setMethod('WALLET')} />
                  Store credit (added to {order.customer?.name ?? 'the customer'}'s wallet)
                </label>
              )}
            </div>
            {MANUAL_REFUND.test(method) && (
              <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                We only record this. You need to send the money back yourself.
              </p>
            )}
          </div>

          <div>
            <Label>Reason (required)</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong size, changed their mind" />
          </div>

          {needsApproval && <ApproverPinField value={pin} onChange={setPin} />}

          {count > 0 && (
            <p className="text-sm">
              Give back about <span className="font-semibold text-foreground">{formatCurrency(estimate)}</span>
              <span className="text-muted-foreground"> (price plus VAT, less any discount)</span>
            </p>
          )}

          <Button className="w-full" isLoading={submit.isPending} disabled={!ready} onClick={() => submit.mutate()}>
            Record Return
          </Button>
        </div>
      </Modal>
    </>
  )
}
