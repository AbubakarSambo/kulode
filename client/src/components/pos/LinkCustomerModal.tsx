import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Modal } from '@/components/shared/Modal'
import { Button, Label, SearchableSelect } from '@/components/ui'
import { customersApi } from '@/api'

interface Props {
  customer: { id: string; name: string }
  isOpen: boolean
  onClose: () => void
  onLinked: (targetId: string) => void
}

/** A customer added from a transfer is really someone already saved: fold them into that customer. */
export function LinkCustomerModal({ customer, isOpen, onClose, onLinked }: Props) {
  const queryClient = useQueryClient()
  const [targetId, setTargetId] = useState('')
  const [search, setSearch] = useState('')

  const { data } = useQuery({
    queryKey: ['customers', { limit: 50, search }],
    queryFn: () => customersApi.list({ limit: 50, search: search || undefined }),
    enabled: isOpen,
  })
  const options = (data?.data ?? [])
    .filter((c) => c.id !== customer.id)
    .map((c) => ({ id: c.id, label: c.phone ? `${c.name} (${c.phone})` : c.name }))

  const link = useMutation({
    mutationFn: () => customersApi.linkTo(customer.id, targetId),
    onSuccess: (target) => {
      toast.success(`Linked to ${target.name}`)
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['orders'] })
      onLinked(target.id)
    },
    onError: (err: unknown) => {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
      toast.error(message || 'Could not link the customer')
    },
  })

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Link to Existing Customer">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Choose who <span className="font-medium text-foreground">{customer.name}</span> really is. Their orders move to
          that customer, later transfers from the same account go there too, and this record is removed. It can't be
          undone.
        </p>
        <div>
          <Label>Customer</Label>
          <SearchableSelect
            options={options}
            value={targetId}
            onChange={setTargetId}
            onSearchChange={setSearch}
            placeholder="Search customers"
          />
        </div>
        <Button className="w-full" isLoading={link.isPending} disabled={!targetId} onClick={() => link.mutate()}>
          Link customer
        </Button>
      </div>
    </Modal>
  )
}
