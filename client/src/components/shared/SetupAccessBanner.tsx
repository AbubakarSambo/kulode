import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui'
import { orgSetupsApi } from '@/api'
import { useAuthStore } from '@/stores/auth'

/** Tells the owner that whoever set up their business can still get in, and lets them end that. */
export function SetupAccessBanner() {
  const user = useAuthStore((state) => state.user)
  const isOwner = !!user?.roles.includes('SUPER_ADMIN') && !user.impersonation
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const key = ['setup-access', user?.organizationId]
  const { data: access } = useQuery({ queryKey: key, queryFn: orgSetupsApi.currentAccess, enabled: isOwner, staleTime: 5 * 60 * 1000 })

  const remove = useMutation({
    mutationFn: orgSetupsApi.removeAccess,
    onSuccess: () => {
      queryClient.setQueryData(key, null)
      toast.success('Access removed')
    },
    onError: () => toast.error('Could not remove access. Try again.'),
  })

  if (!isOwner || !access) return null

  const until = new Date(access.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
      <span>
        {access.managerName} ({access.managerEmail}) set up your business and can access it until {until}.
      </span>
      {confirming ? (
        <span className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>Keep</Button>
          <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate()}>Yes, remove</Button>
        </span>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>Remove access</Button>
      )}
    </div>
  )
}
