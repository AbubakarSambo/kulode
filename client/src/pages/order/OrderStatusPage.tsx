import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, Clock, Loader2, XCircle } from 'lucide-react'
import { Button, Card, CardContent } from '@/components/ui'
import { onlineOrderingApi } from '@/api/onlineOrdering'
import { formatPrice } from '@/lib/utils'
import { posthog } from '@/lib/posthog'

const POLL_MS = 5000
// About two minutes; after that the guest can check again by hand.
const MAX_POLLS = 24

// Where Paystack sends the guest back. Only ever says "received" once the server has the money.
export function OrderStatusPage() {
  const { reference = '' } = useParams()
  const order = useQuery({
    queryKey: ['online-order', reference],
    queryFn: async () => {
      // A failed check says nothing about the payment; the status below is what we trust.
      await onlineOrderingApi.verify(reference).catch(() => undefined)
      return onlineOrderingApi.getStatus(reference)
    },
    refetchInterval: (query) =>
      query.state.data?.status === 'AWAITING_PAYMENT' && query.state.dataUpdateCount < MAX_POLLS ? POLL_MS : false,
  })
  const data = order.data

  useEffect(() => {
    if (data?.status !== 'PAID') return
    // The order is in: don't offer the same basket again.
    try {
      const key = `online-order:${data.slug}`
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
      localStorage.setItem(key, JSON.stringify({ ...saved, quantities: {}, notes: '' }))
    } catch {
      // Storage unavailable: nothing was remembered anyway.
    }
  }, [data?.status, data?.slug])

  // The last step of the guest's funnel, counted once per order however often the page is reopened.
  useEffect(() => {
    if (data?.status !== 'PAID') return
    try {
      const key = `online-order-counted:${reference}`
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      // Storage unavailable: better counted twice than not at all.
    }
    posthog.capture('online_order_confirmed', { restaurant_slug: data.slug, fulfilment: data.fulfilment, amount: data.amountCharged })
  }, [data?.status, data?.slug, data?.fulfilment, data?.amountCharged, reference])

  const call = data?.restaurantPhone && (
    <p className="text-sm text-muted-foreground">
      Questions? Call <a className="font-medium underline" href={`tel:${data.restaurantPhone}`}>{data.restaurantPhone}</a>
    </p>
  )

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-3 pt-6 text-center">
          {order.isLoading && (
            <>
              <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
              <p className="text-muted-foreground">Checking your payment…</p>
            </>
          )}

          {!order.isLoading && !data && (
            <>
              <Clock className="mx-auto h-12 w-12 text-warning" />
              <h1 className="text-xl font-semibold">We couldn't check your order</h1>
              <p className="text-muted-foreground">If you paid, don't pay again. Try once more in a moment.</p>
            </>
          )}

          {data?.status === 'PAID' && (
            <>
              <CheckCircle className="mx-auto h-12 w-12 text-success" />
              <h1 className="text-2xl font-semibold">Order received</h1>
              <p className="text-muted-foreground">
                {data.restaurant} has your {data.fulfilment === 'DELIVERY' ? 'delivery' : 'pickup'} order.
              </p>
              {data.orderCode && (
                <p>
                  Order number <span className="font-mono font-semibold">{data.orderCode}</span>
                </p>
              )}
              <p className="text-sm text-muted-foreground">Paid {formatPrice(data.amountCharged)}</p>
            </>
          )}

          {data?.status === 'AWAITING_PAYMENT' && (
            <>
              <Clock className="mx-auto h-12 w-12 text-warning" />
              <h1 className="text-xl font-semibold">Waiting for your payment</h1>
              <p className="text-muted-foreground">
                A bank transfer can take a few minutes. If you've paid, don't pay again.
              </p>
            </>
          )}

          {data?.status === 'EXPIRED' && (
            <>
              <XCircle className="mx-auto h-12 w-12 text-destructive" />
              <h1 className="text-xl font-semibold">We didn't receive a payment</h1>
              <p className="text-muted-foreground">Your order wasn't sent to the kitchen. If money left your account, call the restaurant.</p>
            </>
          )}

          {data?.status === 'NEEDS_REVIEW' && (
            <>
              <XCircle className="mx-auto h-12 w-12 text-warning" />
              <h1 className="text-xl font-semibold">Please call the restaurant</h1>
              <p className="text-muted-foreground">
                We have your payment, but this order isn't going ahead as placed. Your money is being sent back to you, which can take up to 12 working days.
              </p>
            </>
          )}

          {!order.isLoading && data?.status !== 'PAID' && (
            <Button variant="outline" onClick={() => order.refetch()} isLoading={order.isFetching}>
              Check again
            </Button>
          )}
          {call}
          {data && (
            <p className="text-sm">
              <Link className="font-medium text-primary hover:underline" to={`/order/${data.slug}`}>
                Back to the menu
              </Link>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
