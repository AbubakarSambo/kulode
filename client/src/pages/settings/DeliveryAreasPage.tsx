import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { deliveryAreasApi, type DeliveryArea } from '@/api/deliveryAreas'
import { menuItemsApi } from '@/api/menu'
import { formatCurrency } from '@/lib/utils'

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
function ImportFromMenu() {
  const refresh = useAreas()
  const menu = useQuery({ queryKey: ['menu-items'], queryFn: () => menuItemsApi.list() })
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Record<string, boolean>>({})

  const items = (menu.data ?? []).filter((i) => i.isAvailable)
  const looksLikeDelivery = (i: (typeof items)[number]) => /deliver/i.test(i.name) || i.categories.some((c) => /deliver/i.test(c.name))
  const isPicked = (i: (typeof items)[number]) => picked[i.id] ?? looksLikeDelivery(i)
  const query = search.trim().toLowerCase()
  const shown = items.filter((i) => (query ? i.name.toLowerCase().includes(query) : looksLikeDelivery(i) || picked[i.id]))
  const chosen = items.filter(isPicked)

  const run = useMutation({
    mutationFn: () => deliveryAreasApi.importFromMenu(chosen.map((i) => i.id)),
    onSuccess: ({ added }) => {
      toast.success(`${added} ${added === 1 ? 'area' : 'areas'} added`)
      setPicked({})
      refresh()
    },
    onError: (err) => toast.error(message(err)),
  })

  if (items.length === 0) return null
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div>
          <h2 className="font-semibold">Selling delivery as a menu item?</h2>
          <p className="text-sm text-muted-foreground">
            Tick those items to turn them into areas with the same price. They are then hidden from your menu, not deleted, so past
            orders and reports stay as they are.
          </p>
        </div>
        <Input aria-label="Search menu items" placeholder="Search your menu" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="max-h-64 divide-y overflow-y-auto">
          {shown.map((i) => (
            <li key={i.id}>
              <label className="flex items-center gap-3 py-2">
                <input type="checkbox" className="h-5 w-5" checked={isPicked(i)} onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.checked }))} />
                <span className="flex-1">{i.name}</span>
                <span className="text-sm text-muted-foreground">{formatCurrency(i.price)}</span>
              </label>
            </li>
          ))}
        </ul>
        <Button isLoading={run.isPending} disabled={chosen.length === 0} onClick={() => run.mutate()}>
          Turn {chosen.length || ''} into delivery {chosen.length === 1 ? 'area' : 'areas'}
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
          <ImportFromMenu />
        </div>
      </div>
    </div>
  )
}
