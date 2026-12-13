import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Header } from '@/components/layout'
import { Modal } from '@/components/shared/Modal'
import { Button, Card, CardContent, Input, Label } from '@/components/ui'
import { orgSetupsApi, type OrgSetup } from '@/api'
import { useSwitchOrganization } from '@/hooks'
import { useAuthStore } from '@/stores/auth'
import { cn } from '@/lib/utils'

const apiMessage = (error: any, fallback: string) => { // eslint-disable-line @typescript-eslint/no-explicit-any
  const message = error?.response?.data?.message
  return (Array.isArray(message) ? message[0] : message) || fallback
}

const shortDate = (value: string) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function statusOf(setup: OrgSetup) {
  if (!setup.invitedAt) return setup.accessActive ? 'Setting up · owner not invited' : 'Access ended · owner not invited'
  const joined = setup.ownerHasSignedIn ? 'Owner invited' : 'Owner invited, not signed in yet'
  if (!setup.accessActive) return `${joined} · access ended`
  return `${joined} · access ends ${shortDate(setup.accessExpiresAt as string)}`
}

type FormValues = { organizationName: string; posMode: 'RESTAURANT' | 'RETAIL'; ownerFirstName: string; ownerLastName: string; ownerEmail: string }

/** Creating a business, or (with `setup`) correcting its owner before the invite. */
function SetupForm({ setup, onClose }: { setup?: OrgSetup; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [values, setValues] = useState<FormValues>({
    organizationName: setup?.organizationName ?? '',
    posMode: 'RESTAURANT',
    ownerFirstName: setup?.owner.firstName ?? '',
    ownerLastName: setup?.owner.lastName ?? '',
    ownerEmail: setup?.owner.email ?? '',
  })
  const set = (key: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [key]: e.target.value })

  const save = useMutation({
    mutationFn: () => {
      const owner = { ownerFirstName: values.ownerFirstName, ownerLastName: values.ownerLastName, ownerEmail: values.ownerEmail }
      return setup
        ? orgSetupsApi.updateOwner(setup.id, owner)
        : orgSetupsApi.create({ ...owner, organizationName: values.organizationName, posMode: values.posMode })
    },
    onSuccess: () => {
      toast.success(setup ? 'Owner updated' : 'Business created')
      queryClient.invalidateQueries({ queryKey: ['org-setups'] })
      // The new business also appears in the organization switcher.
      queryClient.invalidateQueries({ queryKey: ['auth', 'my-organizations'] })
      onClose()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not save')),
  })

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={setup ? 'Change owner' : 'New business'}
      description={setup ? setup.organizationName : 'The owner gets no email until you invite them.'}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        {!setup && (
          <>
            <div className="space-y-2">
              <Label htmlFor="setup-business" required>Business name</Label>
              <Input id="setup-business" required minLength={2} value={values.organizationName} onChange={set('organizationName')} />
            </div>
            <div className="space-y-2">
              <Label>Type of business</Label>
              <div className="flex flex-wrap gap-2">
                {(['RESTAURANT', 'RETAIL'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setValues({ ...values, posMode: mode })}
                    className={cn(
                      'cursor-pointer rounded-full px-4 py-2 text-sm font-medium',
                      values.posMode === mode ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
                    )}
                  >
                    {mode === 'RESTAURANT' ? 'Restaurant / bar' : 'Retail store'}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="setup-first" required>Owner first name</Label>
            <Input id="setup-first" required value={values.ownerFirstName} onChange={set('ownerFirstName')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="setup-last" required>Owner last name</Label>
            <Input id="setup-last" required value={values.ownerLastName} onChange={set('ownerLastName')} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="setup-email" required>Owner email</Label>
          <Input id="setup-email" type="email" required value={values.ownerEmail} onChange={set('ownerEmail')} />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{setup ? 'Save' : 'Create business'}</Button>
        </div>
      </form>
    </Modal>
  )
}

export function BusinessSetupsPage() {
  const user = useAuthStore((state) => state.user)
  const allowed = !!(user?.isPlatformManager || user?.isPlatformAdmin)
  const queryClient = useQueryClient()
  const setups = useQuery({ queryKey: ['org-setups'], queryFn: orgSetupsApi.list, enabled: allowed })
  const switchOrg = useSwitchOrganization()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<OrgSetup | null>(null)
  const [inviting, setInviting] = useState<OrgSetup | null>(null)

  const send = useMutation({
    mutationFn: ({ id, resend }: { id: string; resend: boolean }) => (resend ? orgSetupsApi.resendInvite(id) : orgSetupsApi.invite(id)),
    onSuccess: (result) => {
      if (result.emailSent) toast.success(`Invite sent to ${result.owner.email}`)
      else toast.error('The email could not be sent. Use "Resend invite".')
      setInviting(null)
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not send the invite')),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['org-setups'] }),
  })

  if (!allowed) return <Navigate to="/" replace />

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header
        title="Business setups"
        description="Create a business for its owner, set it up, then invite them."
        action={<Button onClick={() => setCreating(true)}>New business</Button>}
      />
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-2">
          {setups.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : setups.isError ? (
            <p className="text-sm text-red-600">Could not load your businesses</p>
          ) : !setups.data?.length ? (
            <p className="text-sm text-muted-foreground">No businesses yet.</p>
          ) : (
            setups.data.map((setup) => {
              // An admin can send invites for anyone; a manager only while their access is active.
              const canSend = setup.accessActive || !!user?.isPlatformAdmin
              return (
                <Card key={setup.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{setup.organizationName}</p>
                      <p className="text-xs text-muted-foreground">
                        {setup.owner.firstName} {setup.owner.lastName} · {setup.owner.email}
                      </p>
                      <p className="text-xs text-muted-foreground">{statusOf(setup)}</p>
                      {user?.isPlatformAdmin && <p className="text-xs text-muted-foreground">Set up by {setup.manager.name}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {setup.canOpen && (
                        <Button variant="outline" disabled={switchOrg.isPending} onClick={() => switchOrg.mutate(setup.organizationId)}>
                          Open
                        </Button>
                      )}
                      {canSend && !setup.invitedAt && (
                        <>
                          <Button variant="outline" onClick={() => setEditing(setup)}>Change owner</Button>
                          <Button onClick={() => setInviting(setup)}>Invite owner</Button>
                        </>
                      )}
                      {canSend && setup.invitedAt && !setup.ownerHasSignedIn && (
                        <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate({ id: setup.id, resend: true })}>
                          Resend invite
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })
          )}
        </div>
      </div>

      {creating && <SetupForm onClose={() => setCreating(false)} />}
      {editing && <SetupForm setup={editing} onClose={() => setEditing(null)} />}
      {inviting && (
        <Modal isOpen onClose={() => setInviting(null)} title="Invite the owner?" description={inviting.organizationName}>
          <div className="space-y-3 text-sm">
            <p>This will:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>permanently delete test orders, payments, shifts, invoices and expenses, keeping the menu, tables, staff and settings</li>
              <li>start the owner's 30-day free trial</li>
              <li>email {inviting.owner.email}</li>
              <li>end the manager's access in 14 days, or sooner if the owner removes it</li>
            </ul>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setInviting(null)}>Cancel</Button>
              <Button disabled={send.isPending} onClick={() => send.mutate({ id: inviting.id, resend: false })}>
                Clear test data and invite
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
