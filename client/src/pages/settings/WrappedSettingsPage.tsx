import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Header } from '@/components/layout'
import { Button, Card, CardContent } from '@/components/ui'
import { wrappedApi } from '@/api'
import type { WrappedLink } from '@/api'

const apiMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback

const linkFor = (token: string) => `${window.location.origin}/wrapped/${token}`

export function WrappedSettingsPage() {
  const queryClient = useQueryClient()
  const settings = useQuery({ queryKey: ['wrapped-settings'], queryFn: wrappedApi.getSettings })
  const enabled = settings.data?.enabled ?? false
  const links = useQuery({ queryKey: ['wrapped-links'], queryFn: wrappedApi.getLinks, enabled })

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['wrapped-settings'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-links'] })
  }

  const toggle = useMutation({
    mutationFn: (on: boolean) => wrappedApi.setEnabled(on),
    onSuccess: (data) => {
      toast.success(data.enabled ? 'Year in review is on' : 'Year in review is off. Every link is now switched off.')
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not update')),
  })

  const generate = useMutation({
    mutationFn: wrappedApi.generate,
    onSuccess: (r) => {
      toast.success(`${r.generated} ${r.generated === 1 ? 'regular has' : 'regulars have'} a review`)
      refresh()
    },
    onError: (e) => toast.error(apiMessage(e, 'Could not build the reviews')),
  })

  const revoke = useMutation({
    mutationFn: ({ customerId, revoked }: { customerId: string; revoked: boolean }) => wrappedApi.setRevoked(customerId, revoked),
    onSuccess: refresh,
    onError: (e) => toast.error(apiMessage(e, 'Could not update')),
  })

  const copy = async (link: WrappedLink) => {
    try {
      await navigator.clipboard.writeText(linkFor(link.token))
      toast.success(`Link for ${link.name} copied`)
    } catch {
      toast.error('Could not copy. Open the link and copy it from the address bar.')
    }
  }

  const s = settings.data

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header title="Year in review" description="A shareable look back at each regular's year with you" />
      <div className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        {settings.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

        {s && !s.available && (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">Year in review is for restaurants, so it isn't available for this business.</CardContent>
          </Card>
        )}

        {s?.available && (
          <>
            <Card>
              <CardContent className="space-y-3 p-4">
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-gray-300"
                    checked={s.enabled}
                    disabled={toggle.isPending}
                    onChange={(e) => toggle.mutate(e.target.checked)}
                  />
                  <span>
                    <span className="font-medium">Let my regulars see their year</span>
                    <span className="mt-1 block text-muted-foreground">
                      Each regular who visited on 3 or more separate days gets a private, animated page: how often they came, their day, their hour,
                      their favourite dish and drink. It never shows what anyone spent. Anyone with a link can open it, so only share a link with the
                      person it belongs to. Switching this off stops every link working.
                    </span>
                  </span>
                </label>

                {s.enabled && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                    <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
                      {generate.isPending ? 'Building…' : s.links > 0 ? `Refresh ${s.year} reviews` : `Build ${s.year} reviews`}
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      {s.links} {s.links === 1 ? 'link' : 'links'}
                      {s.lastGeneratedAt ? ` · built ${new Date(s.lastGeneratedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>

            {s.enabled && links.data && links.data.length > 0 && (
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-y divide-border">
                    {links.data.map((link) => (
                      <li key={link.customerId} className="flex flex-wrap items-center gap-3 p-4">
                        <div className="min-w-0 flex-1">
                          <p className={`truncate font-medium ${link.revoked ? 'text-muted-foreground line-through' : ''}`}>{link.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {link.visits} visits{link.phone ? ` · ${link.phone}` : ''}
                            {link.revoked ? ' · link off' : ''}
                          </p>
                        </div>
                        {!link.revoked && (
                          <>
                            <Button variant="outline" size="sm" onClick={() => copy(link)}>
                              Copy link
                            </Button>
                            <a href={linkFor(link.token)} target="_blank" rel="noreferrer" className="text-sm text-primary underline">
                              Preview
                            </a>
                          </>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={revoke.isPending}
                          onClick={() => revoke.mutate({ customerId: link.customerId, revoked: !link.revoked })}
                        >
                          {link.revoked ? 'Turn back on' : 'Turn off'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {s.enabled && links.data && links.data.length === 0 && s.links === 0 && (
              <p className="text-sm text-muted-foreground">No reviews yet. Press Build to create one for every regular with 3 or more visits.</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
