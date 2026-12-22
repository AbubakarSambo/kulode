import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { toast } from 'sonner'
import { Button, Input, Label, Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui'
import { moniepointApi, type MissedDelivery } from '@/api/moniepoint'
import { formatPrice } from '@/lib/utils'

const MEANING: Record<MissedDelivery, string> = {
  NO_EVENT: 'Moniepoint has no notification for it',
  FAILED: 'Moniepoint tried to send it and failed',
  PENDING: 'Moniepoint has not sent it yet',
  SUCCESS: 'Moniepoint says it was delivered, but it was not recorded',
  UNKNOWN: "Couldn't tell from Moniepoint's log",
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toLocaleDateString('en-CA')
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function MissedNotificationsCard() {
  const [from, setFrom] = useState(daysAgo(1))
  const [to, setTo] = useState(daysAgo(1))
  const check = useMutation({
    mutationFn: () => moniepointApi.checkMissedNotifications(from, to),
    onError: (error: AxiosError<{ message?: string }>) =>
      toast.error(error.response?.data?.message || "Couldn't check Moniepoint"),
  })
  const result = check.data

  return (
    <Card className="border-0">
      <CardHeader>
        <CardTitle className="text-xl font-bold text-foreground">Missed notifications</CardTitle>
        <CardDescription className="text-sm text-muted-foreground">
          See which Moniepoint payments never reached Tarione, and whether Moniepoint tried to send them. This only looks;
          nothing is changed. Upload the statement on Daily Reconciliation first to check every payment on it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="missed-from">From</Label>
            <Input id="missed-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="min-h-[44px]" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="missed-to">To</Label>
            <Input id="missed-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="min-h-[44px]" />
          </div>
          <Button type="button" className="min-h-[44px]" disabled={!from || !to} isLoading={check.isPending} onClick={() => check.mutate()}>
            Check missed notifications
          </Button>
        </div>

        {result && (
          <div className="space-y-3 text-sm">
            <p className="text-foreground">
              {result.statementReceipts
                ? `${result.missingCount} of ${result.statementReceipts} payments on the statement were not received.`
                : 'No uploaded statement covers these days.'}{' '}
              Moniepoint's log returned {result.eventsRead} events
              {result.eventsRead > result.eventsUnderstood && ` (${result.eventsRead - result.eventsUnderstood} unreadable)`}.
              {result.truncated && ' The log was too long to read completely; pick fewer days.'}
            </p>
            {result.subscriptions.length === 0 && (
              <p className="text-amber-800 bg-amber-50 rounded-lg p-3">Moniepoint lists no webhook subscription for this business.</p>
            )}
            {result.subscriptions.map((s, i) => (
              <p key={i} className="break-all text-muted-foreground">
                Subscription {s.status ?? 'unknown'}: {s.endpointUrl}
              </p>
            ))}

            {result.missing.map((m) => (
              <div key={m.reference} className="rounded-xl bg-[#f8f9ff] p-3">
                <div className="flex justify-between gap-3 font-semibold text-foreground">
                  <span>{formatPrice(m.amount)}</span>
                  <span className="text-muted-foreground font-normal">
                    {when(m.at)} · {m.terminalId}
                  </span>
                </div>
                <p>{MEANING[m.delivery]}</p>
              </div>
            ))}
            {result.missingCount > result.missing.length && <p>Only the first {result.missing.length} are shown.</p>}

            {result.unrecordedEventCount > 0 && (
              <details>
                <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">
                  {result.unrecordedEventCount} more in Moniepoint's log that Tarione has no record of
                </summary>
                {result.unrecordedEvents.map((e) => (
                  <p key={e.reference} className="break-all text-muted-foreground">
                    {e.reference}: {MEANING[e.delivery]}
                  </p>
                ))}
              </details>
            )}

            {result.sample != null && (
              <details>
                <summary className="min-h-[44px] cursor-pointer py-3 font-semibold">One event as Moniepoint sent it (for support)</summary>
                <pre className="overflow-x-auto rounded-xl bg-[#f8f9ff] p-3 text-xs">{JSON.stringify(result.sample, null, 2)}</pre>
              </details>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
