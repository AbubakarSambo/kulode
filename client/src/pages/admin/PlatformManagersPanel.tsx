import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { orgSetupsApi } from '@/api'

const apiMessage = (error: any, fallback: string) => error?.response?.data?.message || fallback // eslint-disable-line @typescript-eslint/no-explicit-any

export function PlatformManagersPanel() {
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [removingId, setRemovingId] = useState<string | null>(null)
  const managers = useQuery({ queryKey: ['platform', 'managers'], queryFn: orgSetupsApi.listManagers })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['platform', 'managers'] })

  const add = useMutation({
    mutationFn: orgSetupsApi.addManager,
    onSuccess: () => {
      toast.success('Platform manager added')
      setEmail('')
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not add manager')),
  })
  const remove = useMutation({
    mutationFn: orgSetupsApi.removeManager,
    onSuccess: () => {
      toast.success('Platform manager removed')
      setRemovingId(null)
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not remove manager')),
  })

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <p className="text-sm text-muted-foreground">
            A platform manager can create businesses for owners and set them up. They need an existing Tarione login.{' '}
            <Link to="/setups" className="font-medium text-primary underline-offset-2 hover:underline">See all business setups</Link>
          </p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              add.mutate(email.trim())
            }}
          >
            <div className="min-w-56 flex-1 space-y-1">
              <Label htmlFor="manager-email">Email</Label>
              <Input id="manager-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button type="submit" disabled={add.isPending}>Add manager</Button>
          </form>
        </CardContent>
      </Card>

      {managers.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : managers.isError ? (
        <p className="text-sm text-red-600">Could not load platform managers</p>
      ) : !managers.data?.length ? (
        <p className="text-sm text-muted-foreground">No platform managers yet.</p>
      ) : (
        managers.data.map((m) => (
          <Card key={m.id}>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-semibold">{m.firstName} {m.lastName}</p>
                <p className="text-xs text-muted-foreground">
                  {m.email} · access to {m._count.managedSetups} setup{m._count.managedSetups === 1 ? '' : 's'}
                  {!m.isActive && ' · login deactivated'}
                </p>
              </div>
              {removingId === m.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Ends their access to those setups. Their login and own businesses stay.</span>
                  <Button variant="outline" onClick={() => setRemovingId(null)}>Cancel</Button>
                  <Button disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>Confirm removal</Button>
                </div>
              ) : (
                <Button variant="outline" onClick={() => setRemovingId(m.id)}>Remove</Button>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  )
}
