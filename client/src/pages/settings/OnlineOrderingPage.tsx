import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Link } from 'react-router-dom'
import { Header } from '@/components/layout'
import { deliveryAreasApi } from '@/api/deliveryAreas'
import { menuCategoriesApi } from '@/api/menu'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { onlineOrderingApi, type OnlineOrderingConfig, type OnlineOrderingSettings } from '@/api/onlineOrdering'

const DEFAULTS: OnlineOrderingSettings = {
  enabled: false,
  pickupEnabled: true,
  deliveryEnabled: false,
  deliveryFee: 0,
  opensAt: '00:00',
  closesAt: '23:59',
  applyServiceCharge: false,
  alertPhone: '',
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-3">
      <input type="checkbox" className="h-5 w-5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

// Which categories guests can order from. Saves as it is ticked; the till is not affected.
function OnlineMenuCard() {
  const queryClient = useQueryClient()
  const categories = useQuery({ queryKey: ['menu-categories'], queryFn: () => menuCategoriesApi.list() })
  const update = useMutation({
    mutationFn: ({ id, showOnline }: { id: string; showOnline: boolean }) => menuCategoriesApi.update(id, { showOnline }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['menu-categories'] }),
    onError: () => toast.error('Could not save'),
  })
  if (!categories.data?.length) return null

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="font-medium">Online menu</p>
          <p className="text-sm text-muted-foreground">
            Untick a category to keep it off your ordering link. You can still sell it at the till.
          </p>
        </div>
        {categories.data.map((category) => (
          <Toggle
            key={category.id}
            label={category.name}
            checked={update.isPending && update.variables?.id === category.id ? update.variables.showOnline : category.showOnline}
            onChange={(showOnline) => update.mutate({ id: category.id, showOnline })}
          />
        ))}
      </CardContent>
    </Card>
  )
}

function SettingsForm({ config }: { config: OnlineOrderingConfig }) {
  const queryClient = useQueryClient()
  const saved = config.settings
  const [form, setForm] = useState<OnlineOrderingSettings>(() =>
    saved
      ? {
          enabled: saved.enabled,
          pickupEnabled: saved.pickupEnabled,
          deliveryEnabled: saved.deliveryEnabled,
          deliveryFee: Number(saved.deliveryFee),
          opensAt: saved.opensAt,
          closesAt: saved.closesAt,
          applyServiceCharge: saved.applyServiceCharge,
          alertPhone: saved.alertPhone ?? '',
        }
      : DEFAULTS,
  )
  const set = (patch: Partial<OnlineOrderingSettings>) => setForm((f) => ({ ...f, ...patch }))
  const areas = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list })
  const link = `${window.location.origin}/order/${config.slug}`

  const save = useMutation({
    mutationFn: () => onlineOrderingApi.saveSettings(form),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['online-ordering-settings'] })
      toast.success('Online ordering saved')
    },
    onError: (error: { response?: { data?: { message?: string } } }) =>
      toast.error(error.response?.data?.message || 'Could not save'),
  })

  return (
    <div className="max-w-xl space-y-4">
      {!config.paystackReady && (
        <p className="rounded-xl bg-warning/10 p-3 text-sm">Set up Paystack first: guests pay online before the order reaches the kitchen.</p>
      )}
      <Card>
        <CardContent className="space-y-4 p-4">
          <Toggle label="Take orders online" checked={form.enabled} onChange={(enabled) => set({ enabled })} />
          <Toggle label="Offer pickup" checked={form.pickupEnabled} onChange={(pickupEnabled) => set({ pickupEnabled })} />
          <Toggle label="Offer delivery" checked={form.deliveryEnabled} onChange={(deliveryEnabled) => set({ deliveryEnabled })} />
          {form.deliveryEnabled && (
            <div>
              {areas.data?.length ? (
                <p className="text-sm text-muted-foreground">
                  Guests pay the price of the area they choose. <Link className="font-medium text-primary underline" to="/settings/delivery-areas">Edit delivery areas</Link>
                </p>
              ) : (
                <>
                  <Label htmlFor="delivery-fee">Delivery fee (₦)</Label>
                  <Input id="delivery-fee" type="number" min={0} inputMode="decimal" value={form.deliveryFee} onChange={(e) => set({ deliveryFee: Number(e.target.value) })} />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Different price per area? <Link className="font-medium text-primary underline" to="/settings/delivery-areas">Set up delivery areas</Link>
                  </p>
                </>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="opens-at">Orders from</Label>
              <Input id="opens-at" type="time" value={form.opensAt} onChange={(e) => set({ opensAt: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="closes-at">Orders until</Label>
              <Input id="closes-at" type="time" value={form.closesAt} onChange={(e) => set({ closesAt: e.target.value })} />
            </div>
          </div>
          {config.serviceChargeAvailable && (
            <Toggle label="Add your service charge to online orders" checked={form.applyServiceCharge} onChange={(applyServiceCharge) => set({ applyServiceCharge })} />
          )}
          <div>
            <Label htmlFor="alert-phone">WhatsApp number for online orders (optional)</Label>
            <Input id="alert-phone" type="tel" inputMode="tel" value={form.alertPhone ?? ''} onChange={(e) => set({ alertPhone: e.target.value })} />
            <p className="mt-1 text-xs text-muted-foreground">
              Messaged when a paid order comes in, and again if it isn't accepted within 5 minutes. Left empty, the owner's WhatsApp number is used.
            </p>
          </div>
          <Button onClick={() => save.mutate()} isLoading={save.isPending}>
            Save
          </Button>
        </CardContent>
      </Card>

      <OnlineMenuCard />

      {saved?.enabled && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <p className="font-medium">Your ordering link</p>
            <p className="break-all text-sm text-muted-foreground">{link}</p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copied'))}
              >
                Copy link
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.open(link, '_blank', 'noopener')}>
                Open menu
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

export function OnlineOrderingPage() {
  const config = useQuery({ queryKey: ['online-ordering-settings'], queryFn: onlineOrderingApi.getSettings })
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header title="Online ordering" description="Let guests order and pay from a link" />
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {config.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {config.isError && <p className="text-destructive">Couldn't load your settings.</p>}
        {config.data && <SettingsForm config={config.data} />}
      </div>
    </div>
  )
}
