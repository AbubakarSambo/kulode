import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Truck } from 'lucide-react'
import { Button, Input, Label } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { deliveryAreasApi, type DeliveryArea } from '@/api/deliveryAreas'
import { ordersApi } from '@/api/orders'
import { formatCurrency } from '@/lib/utils'

interface Props {
  orderId: string
  fee: number
  areaName?: string | null
  editable: boolean
  /** Whether this user needs a supervisor's PIN to make the bill smaller */
  needsApproval: boolean
}

/** The delivery line in an order's totals, with the buttons to add, change or remove it. */
export function DeliveryRow({ orderId, fee, areaName, editable, needsApproval }: Props) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [pin, setPin] = useState('')
  const areas = useQuery({ queryKey: ['delivery-areas'], queryFn: deliveryAreasApi.list, enabled: editable })

  const save = useMutation({
    mutationFn: (area: DeliveryArea | null) =>
      ordersApi.setDelivery(orderId, { areaId: area?.id, ...(pin && { approverPin: pin }) }),
    onSuccess: () => {
      setOpen(false)
      setPin('')
      queryClient.invalidateQueries({ queryKey: ['order', orderId] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
    },
    onError: (err: unknown) =>
      toast.error((err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Could not change delivery'),
  })

  const options = areas.data ?? []
  const canEdit = editable && (options.length > 0 || fee > 0)
  if (fee <= 0 && !canEdit) return null

  // Only a cheaper choice (or none) needs the PIN.
  const blocked = (price: number) => needsApproval && price < fee && !/^\d{4}$/.test(pin)

  return (
    <>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          {fee > 0 && <>Delivery{areaName ? ` – ${areaName}` : ''}</>}
          {canEdit && (
            <button type="button" className="flex items-center gap-1 font-semibold text-primary" onClick={() => setOpen(true)}>
              {fee > 0 ? 'Change' : <><Truck className="h-4 w-4" /> Add delivery</>}
            </button>
          )}
        </span>
        {fee > 0 && <span>{formatCurrency(fee)}</span>}
      </div>

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Delivery area">
        <div className="space-y-3">
          {needsApproval && fee > 0 && (
            <div>
              <Label htmlFor="delivery-pin">Supervisor PIN (to charge less or remove)</Label>
              <Input id="delivery-pin" type="password" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value)} />
            </div>
          )}
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {options.map((area) => (
              <Button
                key={area.id}
                variant={area.name === areaName ? 'default' : 'outline'}
                className="w-full justify-between"
                disabled={save.isPending || blocked(area.price)}
                onClick={() => save.mutate(area)}
              >
                <span>{area.name}</span>
                <span>{formatCurrency(area.price)}</span>
              </Button>
            ))}
          </div>
          {fee > 0 && (
            <Button variant="outline" className="w-full text-destructive" disabled={save.isPending || blocked(0)} onClick={() => save.mutate(null)}>
              Remove delivery
            </Button>
          )}
        </div>
      </Modal>
    </>
  )
}
