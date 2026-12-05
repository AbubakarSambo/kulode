import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, ConfirmDialog, Input, Label, Select } from '@/components/ui'
import { wrappedApi } from '@/api'
import { BulkConsentCard } from './BulkConsentCard'
import type { WrappedFunnel, WrappedLink, WrappedSendPreview } from '@/api'

const apiMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback

const linkFor = (token: string) => `${window.location.origin}/wrapped/${token}`

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)

const sentOn = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// One short line on where a diner stands: what was sent, or why a message can't be.
function sendLine(link: WrappedLink): string | null {
  if (link.revoked) return null
  if (link.sendStatus === 'SENT' && link.sentAt) return `Sent ${sentOn(link.sentAt)}`
  if (link.sendStatus === 'PENDING') return 'Queued to send'
  if (link.sendStatus === 'FAILED') return `Failed: ${link.sendError ?? 'not delivered'}`
  if (link.sendStatus === 'SKIPPED') return `Not sent: ${link.sendError ?? 'skipped'}`
  if (!link.phone) return 'No phone number'
  if (!link.hasConsent) return "Hasn't agreed to messages"
  return null
}

const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : null)

function Stat({ value, label, note }: { value: number; label: string; note?: string | null }) {
  return (
    <div>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

const CARD_NAMES: Record<string, string> = {
  visits: 'visits',
  weekday: 'favourite day',
  time: 'time of day',
  meal: 'signature dish',
  drink: 'go-to drink',
  top: 'top items',
  streak: 'streak',
  standing: 'regulars ranking',
}

// What happened after the links went out. "Opened" means they got past the first card, so a link
// preview that WhatsApp fetches by itself is not counted as someone watching.
export function FunnelCard({ funnel }: { funnel: WrappedFunnel }) {
  const base = funnel.sent > 0 ? funnel.sent : funnel.links
  const baseLabel = funnel.sent > 0 ? 'of those sent' : 'of all links'
  const openedNote = percent(funnel.opened, base)
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <p className="font-medium">How it's going</p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <Stat value={funnel.sent} label="Sent on WhatsApp" />
          <Stat value={funnel.opened} label="Opened" note={openedNote ? `${openedNote} ${baseLabel}` : null} />
          <Stat value={funnel.finished} label="Watched to the end" note={percent(funnel.finished, funnel.opened) ? `${percent(funnel.finished, funnel.opened)} of those who opened` : null} />
          <Stat value={funnel.shared} label="Shared it" />
          <Stat value={funnel.brandClicked} label="Tapped Powered by TariOne" />
        </div>
        {funnel.cardShares.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Cards shared as a picture:{' '}
            {funnel.cardShares.map((c) => `${CARD_NAMES[c.card] ?? c.card} (${c.shares})`).join(', ')}.
          </p>
        )}
        {funnel.leftAt.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Where people stopped watching:{' '}
            {funnel.leftAt.map((l) => `card ${l.card} (${l.diners} ${l.diners === 1 ? 'person' : 'people'})`).join(', ')}.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function SendCard({ preview, onSendAll, sending }: { preview: WrappedSendPreview; onSendAll: () => void; sending: boolean }) {
  const parts = [
    preview.alreadySent > 0 && `${preview.alreadySent} already sent`,
    preview.queued > 0 && `${preview.queued} queued`,
    preview.noPhone > 0 && `${preview.noPhone} with no phone number`,
    preview.noConsent > 0 && `${preview.noConsent} who haven't agreed to messages`,
    preview.revoked > 0 && `${preview.revoked} turned off`,
  ].filter(Boolean)

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="font-medium">Send on WhatsApp</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Each person gets one message with their own link. Only customers with a phone number who agreed to be messaged are included. You can record that on the customer's page.
          </p>
        </div>
        {preview.testAccount ? (
          <p className="text-sm text-muted-foreground">This is a demo business, so it never messages customers. Use the test below to see what one would get.</p>
        ) : !preview.sendingEnabled ? (
          <p className="text-sm text-muted-foreground">WhatsApp sending isn't switched on yet.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={onSendAll} disabled={preview.ready === 0 || sending}>
              {preview.ready === 0 ? 'No one to send to' : `Send to ${preview.ready} ${plural(preview.ready, 'person', 'people')}`}
            </Button>
            {parts.length > 0 && <span className="text-sm text-muted-foreground">{parts.join(' · ')}</span>}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function TestCard({ links, disabled, onSend, sending }: { links: WrappedLink[]; disabled: boolean; onSend: (customerId: string, phone: string) => void; sending: boolean }) {
  const [customerId, setCustomerId] = useState('')
  const [phone, setPhone] = useState('')
  const choices = links.filter((l) => !l.revoked)
  // Start on the first diner, and fall back to it if the chosen one is no longer in the list.
  const selected = choices.some((l) => l.customerId === customerId) ? customerId : (choices[0]?.customerId ?? '')

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="font-medium">Try it on yourself</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Sends one diner's link to the number below, so you see exactly what a customer would get. It isn't counted as sent to that diner. A real restaurant can only
            use its own number (the one on your profile or the owner WhatsApp number in settings).
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="wrapped-test-diner">Use this diner's link</Label>
            <Select id="wrapped-test-diner" value={selected} onChange={(e) => setCustomerId(e.target.value)}>
              {choices.map((l) => (
                <option key={l.customerId} value={l.customerId}>
                  {l.name} · {l.visits} visits
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="wrapped-test-phone">Send it to this number</Label>
            <Input id="wrapped-test-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => onSend(selected, phone.trim())} disabled={disabled || sending || !selected || phone.trim() === ''}>
            {sending ? 'Sending…' : 'Send a test to me'}
          </Button>
          {disabled && <span className="text-sm text-muted-foreground">WhatsApp sending isn't switched on yet.</span>}
        </div>
      </CardContent>
    </Card>
  )
}

export function WrappedSettingsPage() {
  const queryClient = useQueryClient()
  const [confirmSendAll, setConfirmSendAll] = useState(false)
  const settings = useQuery({ queryKey: ['wrapped-settings'], queryFn: wrappedApi.getSettings })
  const enabled = settings.data?.enabled ?? false
  const hasLinks = (settings.data?.links ?? 0) > 0
  const links = useQuery({ queryKey: ['wrapped-links'], queryFn: wrappedApi.getLinks, enabled })
  const preview = useQuery({ queryKey: ['wrapped-send-preview'], queryFn: wrappedApi.getSendPreview, enabled: enabled && hasLinks })
  const funnel = useQuery({ queryKey: ['wrapped-funnel'], queryFn: wrappedApi.getAnalytics, enabled: enabled && hasLinks })

  // The queue is worked through in the background, so keep the list fresh while anyone is waiting.
  const queued = (links.data ?? []).some((l) => l.sendStatus === 'PENDING')
  useEffect(() => {
    if (!queued) return
    const id = setInterval(() => {
      queryClient.invalidateQueries({ queryKey: ['wrapped-links'] })
      queryClient.invalidateQueries({ queryKey: ['wrapped-send-preview'] })
    }, 15000)
    return () => clearInterval(id)
  }, [queued, queryClient])

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['wrapped-settings'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-links'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-send-preview'] })
    queryClient.invalidateQueries({ queryKey: ['wrapped-funnel'] })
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

  const sendAll = useMutation({
    mutationFn: wrappedApi.sendAll,
    onSuccess: (r) => {
      setConfirmSendAll(false)
      toast.success(`${r.queued} ${plural(r.queued, 'message')} queued. They go out over the next few minutes.`)
      refresh()
    },
    onError: (e) => {
      setConfirmSendAll(false)
      toast.error(apiMessage(e, 'Could not queue the messages'))
    },
  })

  const sendOne = useMutation({
    mutationFn: (customerId: string) => wrappedApi.sendOne(customerId),
    onSuccess: () => {
      toast.success('Sent')
      refresh()
    },
    onError: (e) => {
      toast.error(apiMessage(e, 'Could not send'))
      refresh()
    },
  })

  const sendTest = useMutation({
    mutationFn: ({ customerId, phone }: { customerId: string; phone: string }) => wrappedApi.sendTest(customerId, phone),
    onSuccess: () => toast.success('Test sent. Check your WhatsApp.'),
    onError: (e) => toast.error(apiMessage(e, 'Could not send the test')),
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
  const canSendOne = (link: WrappedLink) =>
    !!preview.data?.sendingEnabled && !preview.data.testAccount && !link.revoked && !!link.phone && link.hasConsent && link.sendStatus !== 'PENDING'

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
                      their favourite dish and drink. It never shows what anyone spent, and items priced under ₦1,500 (takeout packs, cups, water, small add-ons) are left out. Anyone with a link can open it, so only share a link with the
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

            {s.enabled && funnel.data && funnel.data.links > 0 && <FunnelCard funnel={funnel.data} />}

            {s.enabled && preview.data && <SendCard preview={preview.data} onSendAll={() => setConfirmSendAll(true)} sending={sendAll.isPending} />}

            {s.enabled && preview.data && !preview.data.testAccount && <BulkConsentCard />}

            {s.enabled && preview.data && links.data && links.data.some((l) => !l.revoked) && (
              <TestCard
                links={links.data}
                disabled={!preview.data.sendingEnabled}
                sending={sendTest.isPending}
                onSend={(customerId, phone) => sendTest.mutate({ customerId, phone })}
              />
            )}

            {s.enabled && links.data && links.data.length > 0 && (
              <Card>
                <CardContent className="p-0">
                  <ul className="divide-y divide-border">
                    {links.data.map((link) => {
                      const line = sendLine(link)
                      const usage = [link.openedAt && 'opened', link.finished && 'finished', link.shared && 'shared'].filter(Boolean).join(', ')
                      return (
                        <li key={link.customerId} className="flex flex-wrap items-center gap-3 p-4">
                          <div className="min-w-0 flex-1">
                            <p className={`truncate font-medium ${link.revoked ? 'text-muted-foreground line-through' : ''}`}>{link.name}</p>
                            <p className="text-sm text-muted-foreground">
                              {link.visits} visits{link.phone ? ` · ${link.phone}` : ''}
                              {link.revoked ? ' · link off' : ''}
                              {line ? ` · ${line}` : ''}
                              {usage ? ` · ${usage}` : ''}
                            </p>
                          </div>
                          {canSendOne(link) && (
                            <Button variant="outline" size="sm" disabled={sendOne.isPending} onClick={() => sendOne.mutate(link.customerId)}>
                              {link.sendStatus === 'SENT' ? 'Send again' : 'Send'}
                            </Button>
                          )}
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
                      )
                    })}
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

      <ConfirmDialog
        isOpen={confirmSendAll}
        onClose={() => setConfirmSendAll(false)}
        onConfirm={() => sendAll.mutate()}
        isLoading={sendAll.isPending}
        title={`Send to ${preview.data?.ready ?? 0} ${plural(preview.data?.ready ?? 0, 'person', 'people')}?`}
        description="Each person gets one WhatsApp message with their own private link. Anyone you've already sent to is skipped, so pressing this again never sends twice."
        confirmText="Send"
      />
    </div>
  )
}
