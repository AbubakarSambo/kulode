import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { customersApi } from '@/api'

export const CONSENT_LABEL = 'Customer agrees to receive offers, rewards and updates on WhatsApp'

// Whether this customer has agreed to hear from the restaurant on WhatsApp. It is its own record:
// it does not need loyalty and does not enrol anyone. Year in review and loyalty messages both read it.
export function MessageConsentRow({ customer }: { customer: { id: string; phone?: string | null; messageConsentAt?: string | null } }) {
  const queryClient = useQueryClient()
  const agreed = !!customer.messageConsentAt
  const save = useMutation({
    mutationFn: (consent: boolean) => customersApi.setMessageConsent(customer.id, consent),
    onSuccess: (_, consent) => {
      toast.success(consent ? 'Consent recorded' : 'Consent removed')
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    },
    onError: () => toast.error('Could not save. Try again.'),
  })

  return (
    <div className="space-y-1 text-sm">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 rounded border-gray-300"
          checked={agreed}
          disabled={save.isPending || (!agreed && !customer.phone)}
          onChange={(e) => save.mutate(e.target.checked)}
        />
        <span className="text-foreground">{CONSENT_LABEL}</span>
      </label>
      {agreed && customer.messageConsentAt && (
        <p className="pl-6 text-xs text-muted-foreground">
          Recorded {new Date(customer.messageConsentAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      )}
      {!agreed && !customer.phone && <p className="pl-6 text-xs text-muted-foreground">Add a phone number first.</p>}
    </div>
  )
}
