import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button, Card, CardContent } from '@/components/ui'
import { Modal } from '@/components/shared/Modal'
import { customersApi } from '@/api'
import type { BulkConsentScope } from '@/api'

const apiMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// The owner confirms, once, that their customers agreed to be messaged on WhatsApp. The owner's
// word is what is recorded, so it is a deliberate step: a statement to tick, regulars by default,
// anyone who replied STOP never included, and every batch can be taken back.
export function BulkConsentCard() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<BulkConsentScope>('REGULARS')
  const [confirmed, setConfirmed] = useState(false)

  const preview = useQuery({ queryKey: ['bulk-consent-preview'], queryFn: customersApi.bulkConsentPreview })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['bulk-consent-preview'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-send-preview'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-links'] })
  }

  const record = useMutation({
    mutationFn: () => customersApi.bulkRecordConsent(scope),
    onSuccess: (res) => {
      toast.success(`Consent recorded for ${res.recorded} ${plural(res.recorded, 'customer')}`)
      setOpen(false)
      setConfirmed(false)
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not record consent')),
  })

  const undo = useMutation({
    mutationFn: (batchId: string) => customersApi.undoBulkConsent(batchId),
    onSuccess: (res) => {
      toast.success(`Consent removed for ${res.removed} ${plural(res.removed, 'customer')}`)
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not undo')),
  })

  const p = preview.data
  if (!p || (p.all === 0 && p.batches.length === 0)) return null
  const count = scope === 'REGULARS' ? p.regulars : p.all

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="font-medium">Confirm customers agreed to messages</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {p.all > 0
              ? `${p.all} ${plural(p.all, 'customer')} ${plural(p.all, 'has', 'have')} a phone number but no recorded agreement to WhatsApp messages. If they gave you their number and expect to hear from you, you can confirm that for them here.`
              : 'Everyone with a phone number has a recorded agreement.'}
          </p>
        </div>
        {p.all > 0 && (
          <Button variant="outline" onClick={() => setOpen(true)}>
            Confirm for my customers
          </Button>
        )}
        {p.batches.length > 0 && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {p.batches.map((b) => (
              <li key={b.batchId} className="flex flex-wrap items-center gap-2">
                <span>
                  Confirmed for {b.customers} {plural(b.customers, 'customer')} on {day(b.recordedAt)}
                </span>
                <button type="button" className="text-primary underline disabled:opacity-60" disabled={undo.isPending} onClick={() => undo.mutate(b.batchId)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        )}
        {p.optedOut > 0 && (
          <p className="text-sm text-muted-foreground">
            {p.optedOut} {plural(p.optedOut, 'customer')} replied STOP and will never be included.
          </p>
        )}
      </CardContent>

      <Modal isOpen={open} onClose={() => setOpen(false)} title="Confirm customers agreed to messages" description="Your confirmation is what gets recorded, so please be sure.">
        <div className="space-y-4 text-sm">
          <fieldset className="space-y-2">
            <legend className="sr-only">Who to confirm</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="scope" checked={scope === 'REGULARS'} onChange={() => setScope('REGULARS')} className="mt-0.5" />
              <span>
                My regulars with a Year in review link <span className="text-muted-foreground">({p.regulars}, recommended)</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="scope" checked={scope === 'ALL'} onChange={() => setScope('ALL')} className="mt-0.5" />
              <span>
                Every customer with a phone number <span className="text-muted-foreground">({p.all})</span>
              </span>
            </label>
          </fieldset>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>These customers gave us their number and agreed to hear from us on WhatsApp. I'm responsible for that, and I'll stop messaging anyone who asks.</span>
          </label>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Anyone who replied STOP is never included.</li>
            <li>Anyone with a recorded agreement already is left as they are.</li>
            <li>You can undo this afterwards.</li>
          </ul>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!confirmed || count === 0 || record.isPending} isLoading={record.isPending} onClick={() => record.mutate()}>
              {`Confirm for ${count} ${plural(count, 'customer')}`}
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  )
}
