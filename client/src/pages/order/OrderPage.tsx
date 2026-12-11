import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Minus, Plus, Search } from 'lucide-react'
import { Button, Input, Label, Textarea } from '@/components/ui'
import { onlineOrderingApi, type CheckoutSummary, type Fulfilment, type MenuDish, type PublicMenu } from '@/api/onlineOrdering'
import { cn, formatPrice } from '@/lib/utils'
import { posthog } from '@/lib/posthog'

interface Basket {
  quantities: Record<string, number>
  name: string
  phone: string
  address: string
  areaId: string
  notes: string
  fulfilment: Fulfilment
}

const EMPTY: Basket = { quantities: {}, name: '', phone: '', address: '', areaId: '', notes: '', fulfilment: 'PICKUP' }
const MAX_QUANTITY = 50

const storageKey = (slug: string) => `online-order:${slug}`

// Kept on the phone so a trip to the bank app and back doesn't empty the basket.
function loadBasket(slug: string): Basket {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(storageKey(slug)) ?? '{}') }
  } catch {
    return EMPTY
  }
}

const apiMessage = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message ||
  'Something went wrong. Check your connection and try again.'

function Stepper({ dish, quantity, onChange }: { dish: MenuDish; quantity: number; onChange: (n: number) => void }) {
  if (quantity === 0) {
    return (
      <Button size="sm" variant="outline" onClick={() => onChange(1)} aria-label={`Add ${dish.name}`}>
        Add
      </Button>
    )
  }
  return (
    <div className="flex items-center gap-3">
      <Button size="icon" variant="outline" className="h-9 w-9" onClick={() => onChange(quantity - 1)} aria-label={`Remove one ${dish.name}`}>
        <Minus className="h-4 w-4" />
      </Button>
      <span className="w-5 text-center font-semibold tabular-nums">{quantity}</span>
      <Button size="icon" variant="outline" className="h-9 w-9" onClick={() => onChange(Math.min(quantity + 1, MAX_QUANTITY))} aria-label={`Add one ${dish.name}`}>
        <Plus className="h-4 w-4" />
      </Button>
    </div>
  )
}

function Line({ label, amount, bold }: { label: string; amount: number; bold?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-4', bold && 'text-base font-semibold')}>
      <span className={cn(!bold && 'text-muted-foreground')}>{label}</span>
      <span className="tabular-nums">{formatPrice(amount)}</span>
    </div>
  )
}

// The last screen before Paystack: every charge, from the server, so the guest is never surprised.
function Review({ summary, areaName, onBack }: { summary: CheckoutSummary; areaName?: string; onBack: () => void }) {
  const [leaving, setLeaving] = useState(false)
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" /> Change order
      </button>
      <h2 className="text-lg font-semibold">Check your total</h2>
      <div className="space-y-2 rounded-xl border p-4 text-sm">
        <Line label="Food and drinks" amount={summary.subtotal - (summary.packsAmount ?? 0)} />
        {(summary.packsAmount ?? 0) > 0 && <Line label="Takeaway packs" amount={summary.packsAmount!} />}
        {summary.vatAmount > 0 && <Line label="VAT" amount={summary.vatAmount} />}
        {summary.entertainmentTaxAmount > 0 && <Line label="Entertainment tax" amount={summary.entertainmentTaxAmount} />}
        {summary.serviceChargeAmount > 0 && <Line label="Service charge" amount={summary.serviceChargeAmount} />}
        {summary.deliveryFee > 0 && <Line label={areaName ? `Delivery to ${areaName}` : 'Delivery'} amount={summary.deliveryFee} />}
        <Line label="Payment processing fee" amount={summary.processingFee} />
        <div className="border-t pt-2">
          <Line label="You pay" amount={summary.amountToPay} bold />
        </div>
      </div>
      <Button
        size="lg"
        className="w-full"
        isLoading={leaving}
        onClick={() => {
          setLeaving(true)
          posthog.capture('online_pay_clicked', { amount: summary.amountToPay })
          window.location.assign(summary.paymentUrl)
        }}
      >
        Pay {formatPrice(summary.amountToPay)}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        You'll pay securely on Paystack. Please pay within 45 minutes. Your order reaches the restaurant once payment is confirmed.
      </p>
    </div>
  )
}

function Ordering({ slug, menu }: { slug: string; menu: PublicMenu }) {
  const [searchParams] = useSearchParams()
  const [basket, setBasket] = useState<Basket>(() => loadBasket(slug))
  const [step, setStep] = useState<'menu' | 'details'>('menu')
  const [summary, setSummary] = useState<CheckoutSummary | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [search, setSearch] = useState('')
  // Re-sending an unchanged order reuses the same id, so a retry can't create a second one.
  const attempt = useRef<{ signature: string; id: string } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(slug), JSON.stringify(basket))
    } catch {
      // Private browsing with storage off: the basket just isn't remembered.
    }
  }, [slug, basket])

  const dishes = useMemo(() => new Map(menu.categories.flatMap((c) => c.items).map((d) => [d.id, d])), [menu])
  // A dish that has since sold out drops out of the basket.
  const lines = Object.entries(basket.quantities).flatMap(([id, quantity]) => {
    const dish = dishes.get(id)
    return dish && quantity > 0 ? [{ dish, quantity }] : []
  })
  const count = lines.reduce((n, l) => n + l.quantity, 0)
  const subtotal = lines.reduce((n, l) => n + l.dish.price * l.quantity, 0)

  // Every word must appear in the dish's name, description or category: "chicken rice" finds jollof.
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = menu.categories.flatMap((category) => {
    const items = category.items.filter((dish) => {
      const text = `${dish.name} ${dish.description ?? ''} ${category.name}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
    return items.length > 0 ? [{ ...category, items }] : []
  })

  const fulfilment: Fulfilment =
    basket.fulfilment === 'DELIVERY' ? (menu.deliveryEnabled ? 'DELIVERY' : 'PICKUP') : menu.pickupEnabled ? 'PICKUP' : 'DELIVERY'

  const areas = menu.deliveryAreas ?? []
  // An area since removed by the restaurant drops out, so the guest picks again.
  const area = fulfilment === 'DELIVERY' ? areas.find((a) => a.id === basket.areaId) : undefined

  const set = (patch: Partial<Basket>) => setBasket((b) => ({ ...b, ...patch }))
  const setQuantity = (id: string, quantity: number) => {
    if (count === 0 && quantity > 0) posthog.capture('online_basket_started', { restaurant_slug: slug })
    set({ quantities: { ...basket.quantities, [id]: quantity } })
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    const source = searchParams.get('src') ?? ''
    const order = {
      name: basket.name.trim(),
      phone: basket.phone.trim(),
      fulfilment,
      address: fulfilment === 'DELIVERY' ? basket.address.trim() : undefined,
      deliveryAreaId: area?.id,
      notes: basket.notes.trim() || undefined,
      source: /^[a-z0-9_-]{1,40}$/.test(source) ? source : undefined,
      items: lines.map((l) => ({ menuItemId: l.dish.id, quantity: l.quantity })),
    }
    const signature = JSON.stringify(order)
    if (attempt.current?.signature !== signature) attempt.current = { signature, id: crypto.randomUUID() }
    try {
      setSummary(await onlineOrderingApi.checkout(slug, { ...order, clientRequestId: attempt.current.id }))
      posthog.capture('online_total_shown', { restaurant_slug: slug, fulfilment })
    } catch (err) {
      // A lapsed checkout can't be reused: the next try starts a new one.
      if ((err as { response?: { status?: number } })?.response?.status === 409) attempt.current = null
      setError(apiMessage(err))
      posthog.capture('online_checkout_failed', { restaurant_slug: slug, fulfilment, message: apiMessage(err) })
    } finally {
      setSubmitting(false)
    }
  }

  if (summary) return <Review summary={summary} areaName={area?.name} onBack={() => setSummary(null)} />

  if (step === 'details' && count > 0) {
    return (
      <form onSubmit={submit} className="space-y-4">
        <button type="button" onClick={() => setStep('menu')} className="flex items-center gap-1 text-sm text-muted-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to menu
        </button>

        <ul className="divide-y rounded-xl border">
          {lines.map(({ dish, quantity }) => (
            <li key={dish.id} className="flex items-center justify-between gap-3 p-3">
              <div>
                <p className="font-medium">{dish.name}</p>
                <p className="text-sm text-muted-foreground">{formatPrice(dish.price * quantity)}</p>
              </div>
              <Stepper dish={dish} quantity={quantity} onChange={(n) => setQuantity(dish.id, n)} />
            </li>
          ))}
        </ul>

        {menu.pickupEnabled && menu.deliveryEnabled && (
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Pickup or delivery">
            {(['PICKUP', 'DELIVERY'] as const).map((option) => (
              <Button
                key={option}
                type="button"
                variant={fulfilment === option ? 'default' : 'outline'}
                aria-pressed={fulfilment === option}
                onClick={() => set({ fulfilment: option })}
              >
                {option === 'PICKUP' ? 'Pickup' : areas.length > 0 ? 'Delivery' : `Delivery · ${formatPrice(menu.deliveryFee)}`}
              </Button>
            ))}
          </div>
        )}
        {fulfilment === 'PICKUP' && menu.restaurant.address && (
          <p className="text-sm text-muted-foreground">Collect from {menu.restaurant.address}</p>
        )}

        <div>
          <Label htmlFor="order-name">Your name</Label>
          <Input id="order-name" required minLength={2} maxLength={60} autoComplete="name" value={basket.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="order-phone">Phone number</Label>
          <Input id="order-phone" required type="tel" inputMode="tel" maxLength={25} autoComplete="tel" placeholder="0803 123 4567" value={basket.phone} onChange={(e) => set({ phone: e.target.value })} />
          <p className="mt-1 text-xs text-muted-foreground">So the restaurant can reach you about this order.</p>
        </div>
        {fulfilment === 'DELIVERY' && areas.length > 0 && (
          <div>
            <Label htmlFor="order-area">Delivery area</Label>
            <select
              id="order-area"
              required
              className="h-11 w-full rounded-lg border border-border bg-background px-3 text-base"
              value={area?.id ?? ''}
              onChange={(e) => set({ areaId: e.target.value })}
            >
              <option value="" disabled>Choose your area</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>{a.name} · {formatPrice(a.price)}</option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              Area not listed? We can't deliver there online.{menu.pickupEnabled && ' Choose pickup'}
              {menu.restaurant.phone && <>{menu.pickupEnabled ? ' or call ' : ' Call '}<a className="underline" href={`tel:${menu.restaurant.phone}`}>{menu.restaurant.phone}</a></>}
              .
            </p>
          </div>
        )}
        {fulfilment === 'DELIVERY' && (
          <div>
            <Label htmlFor="order-address">Delivery address</Label>
            <Textarea id="order-address" required minLength={5} maxLength={300} autoComplete="street-address" value={basket.address} onChange={(e) => set({ address: e.target.value })} />
          </div>
        )}
        <div>
          <Label htmlFor="order-notes">Anything we should know? (optional)</Label>
          <Textarea id="order-notes" maxLength={200} value={basket.notes} onChange={(e) => set({ notes: e.target.value })} />
        </div>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" isLoading={submitting} disabled={!menu.open}>
          See total and pay
        </Button>
      </form>
    )
  }

  return (
    <div className="space-y-6 pb-24">
      {menu.categories.length === 0 && <p className="text-center text-muted-foreground">Nothing is available to order right now.</p>}
      {menu.categories.length > 0 && (
        <div className="sticky top-0 z-10 -mx-4 bg-background px-4 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search the menu" placeholder="Search the menu" className="pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
      )}
      {menu.categories.length > 0 && shown.length === 0 && (
        <p className="text-center text-muted-foreground">Nothing on the menu matches "{search.trim()}".</p>
      )}
      {shown.map((category) => (
        <section key={category.id}>
          <h2 className="mb-2 text-lg font-semibold">{category.name}</h2>
          <ul className="divide-y rounded-xl border">
            {category.items.map((dish) => (
              <li key={dish.id} className="flex items-center gap-3 p-3">
                {dish.imageUrl && <img src={dish.imageUrl} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{dish.name}</p>
                  {dish.description && <p className="line-clamp-2 text-sm text-muted-foreground">{dish.description}</p>}
                  <p className="text-sm">
                    {formatPrice(dish.price)}
                    {dish.packPrice ? <span className="text-muted-foreground"> + {formatPrice(dish.packPrice)} takeaway pack</span> : null}
                  </p>
                </div>
                <Stepper dish={dish} quantity={basket.quantities[dish.id] ?? 0} onChange={(n) => setQuantity(dish.id, n)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t bg-background p-3">
          <Button size="lg" className="mx-auto flex w-full max-w-xl justify-between" onClick={() => { posthog.capture('online_details_opened', { restaurant_slug: slug }); setStep('details') }}>
            <span>
              View order · {count} {count === 1 ? 'item' : 'items'}
            </span>
            <span>{formatPrice(subtotal)}</span>
          </Button>
        </div>
      )}
    </div>
  )
}

export function OrderPage() {
  const { slug = '' } = useParams()
  const menu = useQuery({ queryKey: ['public-menu', slug], queryFn: () => onlineOrderingApi.getMenu(slug), retry: 1 })

  useEffect(() => {
    if (menu.data) document.title = `Order from ${menu.data.restaurant.name}`
  }, [menu.data])

  const isOpen = menu.data?.open
  useEffect(() => {
    if (isOpen === undefined) return
    posthog.capture('online_menu_viewed', { restaurant_slug: slug, open: isOpen, traffic_source: new URLSearchParams(window.location.search).get('src') })
  }, [slug, isOpen])

  if (menu.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    )
  }
  if (!menu.data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-lg font-semibold">We couldn't open this menu</p>
        <p className="text-muted-foreground">{apiMessage(menu.error)}</p>
        <Button variant="outline" onClick={() => menu.refetch()}>
          Try again
        </Button>
      </div>
    )
  }

  const { restaurant, open, opensAt, closesAt } = menu.data
  return (
    // Scrolls itself: the global overflow-x on body stops the search box from sticking otherwise.
    <div className="h-dvh overflow-y-auto">
      <main className="mx-auto max-w-xl bg-background p-4">
        <header className="mb-4 flex items-center gap-3">
          {restaurant.logo && <img src={restaurant.logo} alt="" className="h-12 w-12 rounded-xl object-cover" />}
          <div>
            <h1 className="text-xl font-semibold">{restaurant.name}</h1>
            <p className="text-sm text-muted-foreground">Order online</p>
          </div>
        </header>
        {!open && (
          <p className="mb-4 rounded-xl bg-warning/10 p-3 text-sm">
            We're closed for online orders right now. We take them from {opensAt} to {closesAt}.
          </p>
        )}
        <Ordering slug={slug} menu={menu.data} />
      </main>
    </div>
  )
}
