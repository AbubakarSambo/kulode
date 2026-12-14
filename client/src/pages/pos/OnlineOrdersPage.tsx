import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { ordersApi } from '@/api'
import { onlineOrderDeskApi, type DeskOrder } from '@/api/onlineOrdering'
import { useAuthStore } from '@/stores/auth'
import { can } from '@/lib/permissions'
import { formatPrice } from '@/lib/utils'

const errorMessage = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Something went wrong. Try again.'

/** The guest is told on WhatsApp; if that failed, staff need to know so they can phone. */
function reportNotified(done: string, order: DeskOrder, result: { notified: boolean }) {
  if (result.notified) toast.success(`${done}. ${order.customerName} has been messaged.`)
  else toast.warning(`${done}, but the WhatsApp message failed. Call ${order.customerPhone}.`, { duration: 15_000 })
}

const minutesAgo = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000))
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function Details({ order }: { order: DeskOrder }) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">
            {order.code} · {order.fulfilment === 'DELIVERY' ? 'Delivery' : 'Pickup'}
          </p>
          <p className="text-sm">
            {order.customerName} ·{' '}
            <a className="underline" href={`tel:${order.customerPhone}`}>
              {order.customerPhone}
            </a>
          </p>
          {order.address && <p className="text-sm">{order.deliveryAreaName && <strong>{order.deliveryAreaName} · </strong>}{order.address}</p>}
        </div>
        <div className="text-right">
          <p className="font-semibold">{formatPrice(order.paidAmount)}</p>
          {order.paidAt && (
            <p className="text-xs text-muted-foreground">paid {minutesAgo(order.paidAt)} ago</p>
          )}
        </div>
      </div>
      <ul className="text-sm">
        {order.items.map((item, i) => (
          <li key={i}>
            {item.quantity} × {item.name}
            {item.notes && <span className="text-muted-foreground"> ({item.notes})</span>}
          </li>
        ))}
      </ul>
      {order.notes && <p className="rounded-lg bg-muted p-2 text-sm">{order.notes}</p>}
    </>
  )
}

export function OnlineOrdersPage() {
  const user = useAuthStore((state) => state.user)
  const queryClient = useQueryClient()
  const [declining, setDeclining] = useState<DeskOrder | null>(null)
  const [reason, setReason] = useState('')
  const [refunding, setRefunding] = useState<DeskOrder | null>(null)

  const orders = useQuery({
    queryKey: ['online-orders', 'list', user?.organizationId],
    queryFn: onlineOrderDeskApi.list,
    refetchInterval: 10_000,
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['online-orders'] })

  const action = useMutation({
    mutationFn: async ({ order, run }: { order: DeskOrder; run: 'accept' | 'ready' | 'done' }) => {
      if (run === 'done') {
        // Already paid: closing takes nothing more.
        await ordersApi.close(order.orderId!, { paymentMethod: 'NO_CHARGE' })
        toast.success('Order completed')
      } else if (run === 'accept') {
        reportNotified('Order accepted', order, await onlineOrderDeskApi.accept(order.id))
      } else {
        reportNotified('Marked', order, await onlineOrderDeskApi.ready(order.id))
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: refresh,
  })

  const decline = useMutation({
    mutationFn: async (order: DeskOrder) => reportNotified('Order declined', order, await onlineOrderDeskApi.decline(order.id, reason.trim() || undefined)),
    onSuccess: () => {
      setDeclining(null)
      setReason('')
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: refresh,
  })

  const refunded = useMutation({
    mutationFn: (order: DeskOrder) => onlineOrderDeskApi.refunded(order.id),
    onSuccess: () => setRefunding(null),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: refresh,
  })

  const busy = (order: DeskOrder) => action.isPending && action.variables?.order.id === order.id

  const card = (order: DeskOrder) => (
    <Card key={order.id}>
      <CardContent className="space-y-3 p-4">
        <Details order={order} />
        <div className="flex flex-wrap items-center gap-2">
          {!order.acceptedAt && (
            <Button isLoading={busy(order)} onClick={() => action.mutate({ order, run: 'accept' })}>
              Accept
            </Button>
          )}
          {order.acceptedAt && !order.readyAt && (
            <Button isLoading={busy(order)} onClick={() => action.mutate({ order, run: 'ready' })}>
              {order.fulfilment === 'DELIVERY' ? 'Out for delivery' : 'Ready for pickup'}
            </Button>
          )}
          {order.readyAt && (
            <Button isLoading={busy(order)} onClick={() => action.mutate({ order, run: 'done' })}>
              {order.fulfilment === 'DELIVERY' ? 'Delivered' : 'Collected'}
            </Button>
          )}
          {!order.readyAt && (!order.acceptedAt || can(user, 'ORDER_APPROVE')) && (
            <Button variant="outline" onClick={() => setDeclining(order)}>
              {order.acceptedAt ? 'Cancel order' : 'Decline'}
            </Button>
          )}
          <Link className="ml-auto text-sm text-primary hover:underline" to={`/pos/orders/${order.orderId}`}>
            Open at till
          </Link>
        </div>
        {order.acceptedAt && !order.readyAt && !can(user, 'ORDER_APPROVE') && (
          <p className="text-xs text-muted-foreground">Can't fulfil it? Ask a supervisor to cancel it.</p>
        )}
      </CardContent>
    </Card>
  )

  const active = orders.data?.active ?? []
  const waiting = active.filter((o) => !o.acceptedAt)
  const inProgress = active.filter((o) => o.acceptedAt)
  const refunds = orders.data?.refunds ?? []

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header title="Online orders" description="Paid orders from your ordering link" />
      <div className="flex-1 space-y-6 overflow-auto p-4 sm:p-6">
        {orders.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {orders.isError && <p className="text-destructive">Couldn't load online orders.</p>}
        {orders.data && active.length === 0 && refunds.length === 0 && (
          <p className="text-muted-foreground">No online orders right now. New ones appear here once paid.</p>
        )}

        {[
          { title: 'To accept', list: waiting },
          { title: 'In progress', list: inProgress },
        ].map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title}>
                <h2 className="mb-2 text-lg font-semibold">{title}</h2>
                <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map(card)}</div>
              </section>
            ),
        )}

        {refunds.length > 0 && (
          <section>
            <h2 className="mb-1 text-lg font-semibold">Refunds</h2>
            <p className="mb-2 text-sm text-muted-foreground">
              The money goes back automatically, and each one leaves this list once Paystack confirms it.
            </p>
            <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
              {refunds.map((order) => (
                <Card key={order.id}>
                  <CardContent className="space-y-3 p-4">
                    <Details order={order} />
                    {order.reviewReason && <p className="text-sm text-destructive">{order.reviewReason}</p>}
                    {order.refundError ? (
                      <p className="text-sm font-medium text-destructive">
                        Refund needs help: {order.refundError}. Send Tari1 the reference below.
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {order.refundRequestedAt ? 'Refund sent. It can take up to 12 working days.' : 'Refund being sent…'}
                      </p>
                    )}
                    <p className="break-all font-mono text-xs text-muted-foreground">{order.reference}</p>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigator.clipboard.writeText(order.reference).then(() => toast.success('Reference copied'))}
                      >
                        Copy reference
                      </Button>
                      {can(user, 'ONLINE_ORDERS_REFUND') && (
                        <Button size="sm" onClick={() => setRefunding(order)}>
                          Mark refunded
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        )}
      </div>

      <Modal isOpen={!!declining} onClose={() => setDeclining(null)} title="Decline order">
        {declining && (
          <div className="space-y-4">
            <p className="text-sm">
              {declining.customerName} paid {formatPrice(declining.paidAmount)}. They'll be told the restaurant can't take the
              order, and their money will be sent back to them.
            </p>
            <div>
              <Label htmlFor="decline-reason">Reason (for your records)</Label>
              <Input id="decline-reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Out of stock" />
            </div>
            <Button variant="destructive" className="w-full" isLoading={decline.isPending} onClick={() => decline.mutate(declining)}>
              Decline and tell the guest
            </Button>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!refunding} onClose={() => setRefunding(null)} title="Mark as refunded">
        {refunding && (
          <div className="space-y-4">
            <p className="text-sm">
              Only do this once {formatPrice(refunding.paidAmount)} has gone back to {refunding.customerName}. This doesn't send
              any money; it removes the payment from your takings.
            </p>
            <Button className="w-full" isLoading={refunded.isPending} onClick={() => refunded.mutate(refunding)}>
              I've refunded it
            </Button>
          </div>
        )}
      </Modal>
    </div>
  )
}
