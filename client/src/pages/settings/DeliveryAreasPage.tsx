import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { deliveryAreasApi, type DeliveryArea } from '@/api/deliveryAreas'
import { menuItemsApi } from '@/api/menu'
import { formatCurrency } from '@/lib/utils'
import { areaNameFromDish } from '@/lib/deliveryAreaName'

const message = (err: unknown) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Something went wrong'

function useAreas() {
  const queryClient = useQueryClient()
  return () => {
    queryClient.invalidateQueries({ queryKey: ['delivery-areas'] })
    queryClient.invalidateQueries({ queryKey: ['menu-items'] })
  }
}

function AreaRow({ area }: { area: DeliveryArea }) {
  const refresh = useAreas()
  const [name, setName] = useState(area.name)
  const [price, setPrice] = useState(String(area.price))
  const changed = name.trim() !== area.name || Number(price) !== area.price
  const save = useMutation({
    mutationFn: () => deliveryAreasApi.update(area.id, { name, price: Number(price) }),
    onSuccess: () => { toast.success('Saved'); refresh() },
    onError: (err) => toast.error(message(err)),
  })
  const remove = useMutation({
    mutationFn: () => deliveryAreasApi.remove(area.id),
    onSuccess: refresh,
    onError: (err) => toast.error(message(err)),
  })
  return (
    <li className="flex items-center gap-2">
      <Input aria-label={`Name of ${area.name}`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <Input aria-label={`Price for ${area.name}`} className="w-32" type="number" min={0} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
      {changed ? (
        <Button size="sm" isLoading={save.isPending} disabled={!name.trim() || price === ''} onClick={() => save.mutate()}>Save</Button>
      ) : (
        <Button size="icon" variant="outline" aria-label={`Remove ${area.name}`} disabled={remove.isPending} onClick={() => remove.mutate()}>
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </li>
  )
}

// For restaurants that have been selling delivery as a menu item: move those across in one go.
function ImportFromMenu({ areas }: { areas: DeliveryArea[] }) {
  const refresh = useAreas()
  const menu = useQuery({ queryKey: ['menu-items'], queryFn: () => menuItemsApi.list() })
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [names, setNames] = useState<Record<string, string>>({})
  // Price chosen for a name that came with more than one, by lower-cased name.
  const [prices, setPrices] = useState<Record<string, number>>({})

  const items = (menu.data ?? []).filter((i) => i.isAvailable)
  const looksLikeDelivery = (i: (typeof items)[number]) => /deliver/i.test(i.name) || i.categories.some((c) => /deliver/i.test(c.name))
  const isPicked = (i: (typeof items)[number]) => picked[i.id] ?? looksLikeDelivery(i)
  const nameOf = (i: (typeof items)[number]) => names[i.id] ?? areaNameFromDish(i.name)
  const query = search.trim().toLowerCase()
  const shown = items.filter((i) => (query ? i.name.toLowerCase().includes(query) : looksLikeDelivery(i) || picked[i.id]))
  const chosen = items.filter(isPicked)

  const groups = new Map<string, { name: string; prices: number[] }>()
  for (const i of chosen) {
    const name = nameOf(i).trim()
    const group = groups.get(name.toLowerCase()) ?? { name, prices: [] }
    if (!group.prices.includes(Number(i.price))) group.prices.push(Number(i.price))
    groups.set(name.toLowerCase(), group)
  }
  const existing = new Map(areas.map((a) => [a.name.toLowerCase(), a]))
  const clashes = [...groups].filter(([key, g]) => g.prices.length > 1 && !existing.has(key))
  const unresolved = clashes.filter(([key, g]) => !g.prices.includes(prices[key]))
  const missingName = chosen.some((i) => !nameOf(i).trim())

  const run = useMutation({
    mutationFn: () =>
      deliveryAreasApi.importFromMenu(
        chosen.map((i) => {
          const name = nameOf(i).trim()
          const key = name.toLowerCase()
          const group = groups.get(key)!
          const price = existing.get(key)?.price ?? (group.prices.length > 1 ? prices[key] : group.prices[0])
          return { menuItemId: i.id, name, price }
        }),
      ),
    onSuccess: ({ added }) => {
      toast.success(`${added} ${added === 1 ? 'area' : 'areas'} added`)
      setPicked({})
      refresh()
    },
    onError: (err) => toast.error(message(err)),
  })

  if (shown.length === 0 && !query && !items.some(looksLikeDelivery)) return null
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div>
          <h2 className="font-semibold">Selling delivery as a menu item?</h2>
          <p className="text-sm text-muted-foreground">
            Tick those items and check the area names. They are then hidden from your menu, not deleted, so past orders and reports
            stay as they are.
          </p>
        </div>
        <Input aria-label="Search menu items" placeholder="Search your menu" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="divide-y">
          {shown.map((i) => (
            <li key={i.id} className="py-2">
              <label className="flex items-center gap-3">
                <input type="checkbox" className="h-5 w-5" checked={isPicked(i)} onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.checked }))} />
                <span className="flex-1 text-sm">{i.name}</span>
                <span className="text-sm text-muted-foreground">{formatCurrency(i.price)}</span>
              </label>
              {isPicked(i) && (
                <div className="mt-1 flex items-center gap-2 pl-8">
                  <span className="text-xs text-muted-foreground">Area</span>
                  <Input
                    aria-label={`Area name for ${i.name}`}
                    className="h-8 text-sm"
                    maxLength={60}
                    value={nameOf(i)}
                    onChange={(e) => setNames((n) => ({ ...n, [i.id]: e.target.value }))}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        {clashes.map(([key, group]) => (
          <div key={key} className="rounded-xl border border-border bg-muted/50 p-3">
            <p className="mb-2 text-sm">
              <strong>{group.name}</strong> has more than one price. Choose the one you charge, or give one a different area name.
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Price for ${group.name}`}>
              {group.prices.map((price) => (
                <Button key={price} size="sm" variant={prices[key] === price ? 'default' : 'outline'} aria-pressed={prices[key] === price} onClick={() => setPrices((p) => ({ ...p, [key]: price }))}>
                  {formatCurrency(price)}
                </Button>
              ))}
            </div>
          </div>
        ))}
        {[...groups].filter(([key]) => existing.has(key)).map(([key]) => (
          <p key={key} className="text-xs text-muted-foreground">
            You already have {existing.get(key)!.name} at {formatCurrency(existing.get(key)!.price)}; that price is kept.
          </p>
        ))}
        <Button isLoading={run.isPending} disabled={chosen.length === 0 || unresolved.length > 0 || missingName} onClick={() => run.mutate()}>
          Move {chosen.length || ''} {chosen.length === 1 ? 'item' : 'items'} to delivery areas
        </Button>
      </CardContent>
    </Card>
  )
}

export function DeliveryAreasPage() {
  const refresh = useAreas()
  const areas = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list })
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const add = useMutation({
    mutationFn: () => deliveryAreasApi.create({ name, price: Number(price) }),
    onSuccess: () => { setName(''); setPrice(''); refresh() },
    onError: (err) => toast.error(message(err)),
  })

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header title="Delivery areas" description="Where you deliver and what you charge, at the till and online" />
      <div className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto max-w-xl space-y-4">
          <Card>
            <CardContent className="space-y-3 pt-6">
              {areas.data?.length === 0 && <p className="text-sm text-muted-foreground">No areas yet.</p>}
              <ul className="space-y-2">
                {areas.data?.map((area) => <AreaRow key={`${area.id}:${area.name}:${area.price}`} area={area} />)}
              </ul>
              <form
                className="flex items-end gap-2 border-t pt-3"
                onSubmit={(e) => { e.preventDefault(); add.mutate() }}
              >
                <div className="flex-1">
                  <Label htmlFor="area-name">Area</Label>
                  <Input id="area-name" required maxLength={60} placeholder="e.g. Wuse 2" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="w-32">
                  <Label htmlFor="area-price">Price (₦)</Label>
                  <Input id="area-price" required type="number" min={0} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
                </div>
                <Button type="submit" isLoading={add.isPending}>Add</Button>
              </form>
              <p className="text-xs text-muted-foreground">No VAT or service charge is added to delivery.</p>
            </CardContent>
          </Card>
          {areas.data && <ImportFromMenu areas={areas.data} />}
        </div>
      </div>
    </div>
  )
}
