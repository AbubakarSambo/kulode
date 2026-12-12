import { useQuery } from '@tanstack/react-query'
import { Card } from '@/components/ui'
import { platformApi } from '@/api/platform'
import { formatCurrency } from '@/lib/utils'
import type { PlatformWarRoom, WarRoomVenue } from '@/types'

const REFRESH_MS = 60_000

const lagos = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleString('en-GB', { ...options, timeZone: 'Africa/Lagos' })

const SEVERITY = {
  critical: { label: 'Act now', className: 'bg-[#ffdad6] text-[#ba1a1a]' },
  warning: { label: 'Watch', className: 'bg-[#ffddb8] text-[#4c2205]' },
  info: { label: 'Follow up', className: 'bg-[#e5eeff] text-[#0037b0]' },
}

const CARD = 'border-0 shadow-[0px_12px_32px_rgba(0,55,176,0.04)] rounded-3xl bg-white'

function Tile({ label, value, note }: { label: string; value: string; note: React.ReactNode }) {
  return (
    <Card className={`${CARD} p-5`}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#434655]">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tracking-tight text-[#121c28] tabular-nums">{value}</p>
      <p className="mt-1 text-[11px] text-[#434655]">{note}</p>
    </Card>
  )
}

function Percent({ value }: { value: number }) {
  return (
    <span className={`font-semibold ${value < 0 ? 'text-[#ba1a1a]' : 'text-[#006c49]'}`}>
      {value > 0 ? '+' : ''}
      {value}%
    </span>
  )
}

function against(current: number, previous: number, format: (n: number) => string) {
  if (previous === 0) return 'Nothing by this time last week'
  return (
    <>
      <Percent value={Math.round(((current - previous) / previous) * 100)} /> vs {format(previous)} by this time last week
    </>
  )
}

function Sparkline({ counts }: { counts: number[] }) {
  const max = Math.max(...counts, 1)
  return (
    <div className="flex h-6 w-24 items-end gap-px" title={`Orders per day, last ${counts.length} days`}>
      {counts.map((count, i) => (
        <span
          key={i}
          className={`flex-1 rounded-sm ${i === counts.length - 1 ? 'bg-[#a5b8e8]' : 'bg-[#0037b0]'}`}
          style={{ height: `${Math.max((count / max) * 100, 4)}%` }}
        />
      ))}
    </div>
  )
}

function plan(venue: WarRoomVenue) {
  if (venue.isGrandfathered) return 'Grandfathered'
  if (venue.subscriptionStatus === 'TRIALING') return 'Trial'
  if (venue.subscriptionStatus === 'ACTIVE') return venue.planTier.charAt(0) + venue.planTier.slice(1).toLowerCase()
  return venue.subscriptionStatus.charAt(0) + venue.subscriptionStatus.slice(1).toLowerCase().replace('_', ' ')
}

function NeedsAction({ items, onOpen }: { items: PlatformWarRoom['attention']; onOpen: (id: string) => void }) {
  return (
    <Card className={`${CARD} p-6`}>
      <h3 className="text-sm font-bold text-[#121c28] mb-3">Needs action</h3>
      {items.length === 0 ? (
        <p className="py-4 text-xs text-[#434655]">Nothing needs you right now.</p>
      ) : (
        <ul className="max-h-80 overflow-auto">
          {items.map((item) => (
            <li key={`${item.organizationId}-${item.kind}`} className="rounded-xl odd:bg-[#eef4ff]">
              <button
                type="button"
                onClick={() => onOpen(item.organizationId)}
                className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 px-3 py-2 text-left"
              >
                <span
                  className={`w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-[10px] font-bold ${SEVERITY[item.severity].className}`}
                >
                  {SEVERITY[item.severity].label}
                </span>
                <span className="text-xs font-semibold text-[#121c28]">{item.name}</span>
                <span className="text-xs text-[#434655]">{item.reason}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Venues({ venues, onOpen }: { venues: WarRoomVenue[]; onOpen: (id: string) => void }) {
  const cell = 'px-3 py-2 text-right whitespace-nowrap'
  return (
    <Card className={`${CARD} p-6`}>
      <h3 className="text-sm font-bold text-[#121c28]">Venues</h3>
      <p className="text-[11px] text-[#434655] mb-3">
        Sales are order value, cancelled orders left out. "Vs usual" is the last 7 full days against the venue's own
        weekly average before that.
      </p>
      {venues.length === 0 ? (
        <p className="py-4 text-xs text-[#434655]">No venue has taken an order yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-[#121c28] tabular-nums">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-[#434655]">
                <th className="px-3 py-2 text-left">Venue</th>
                <th className={cell}>Today</th>
                <th className={cell}>Sales today</th>
                <th className={cell}>7 days</th>
                <th className={cell}>Sales 7 days</th>
                <th className={cell}>Vs usual</th>
                <th className="px-3 py-2 text-left">14 days</th>
                <th className="px-3 py-2 text-left">Plan</th>
                <th className={cell}>Ends</th>
                <th className="px-3 py-2 text-left">Printing</th>
                <th className={cell}>Last order</th>
              </tr>
            </thead>
            <tbody>
              {venues.map((venue) => (
                <tr key={venue.id} className="odd:bg-[#eef4ff]">
                  <td className="px-3 py-1">
                    <button
                      type="button"
                      onClick={() => onOpen(venue.id)}
                      className="min-h-[44px] cursor-pointer text-left font-semibold text-[#0037b0]"
                    >
                      {venue.name}
                    </button>
                  </td>
                  <td className={cell}>{venue.today.orders}</td>
                  <td className={cell}>{formatCurrency(Math.round(venue.today.sales))}</td>
                  <td className={cell}>{venue.week.orders}</td>
                  <td className={cell}>{formatCurrency(Math.round(venue.week.sales))}</td>
                  <td className={cell}>
                    {venue.changeFromUsual === null ? (
                      <span className="text-[#434655]">—</span>
                    ) : (
                      <Percent value={venue.changeFromUsual} />
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <Sparkline counts={venue.sparkline} />
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{plan(venue)}</td>
                  <td className={cell}>
                    {venue.planEndsAt && !venue.isGrandfathered
                      ? lagos(venue.planEndsAt, { day: 'numeric', month: 'short', year: '2-digit' })
                      : '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {venue.printAgent === 'NONE' ? (
                      <span className="text-[#434655]">Not set up</span>
                    ) : venue.printAgent === 'ONLINE' ? (
                      <span className="text-[#006c49]">Online</span>
                    ) : (
                      <span className="text-[#ba1a1a]">Offline</span>
                    )}
                    {venue.failedPrintsWeek > 0 && (
                      <span className="ml-1 text-[#434655]">· {venue.failedPrintsWeek} failed in 7 days</span>
                    )}
                  </td>
                  <td className={cell}>
                    {venue.lastOrderAt
                      ? lagos(venue.lastOrderAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** The platform owner's live view: how today is going, what needs doing, and every venue. */
export function WarRoomPanel({ onOpenOrganization }: { onOpenOrganization: (id: string) => void }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['platform', 'war-room'],
    queryFn: () => platformApi.getWarRoom(),
    refetchInterval: REFRESH_MS,
  })

  if (isLoading) return <p className="py-12 text-center text-xs font-semibold text-[#434655]">Loading the war room...</p>
  // A failed refresh keeps the last figures on screen, with a warning, rather than blanking the page.
  if (!data) return <p className="py-12 text-center text-xs font-semibold text-[#ba1a1a]">Couldn't load the war room.</p>

  const s = data.summary
  return (
    <div className="space-y-6">
      <p className="text-[11px] text-[#434655]">
        {isError && <span className="font-semibold text-[#ba1a1a]">Refresh failed. </span>}
        As at {lagos(data.generatedAt, { hour: '2-digit', minute: '2-digit' })} Lagos, refreshes every minute. A day runs
        from 5am. Counting from {lagos(data.dataStart, { day: 'numeric', month: 'long', year: 'numeric' })}, without test
        or demo accounts.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Tile
          label="Orders today"
          value={s.ordersToday.toLocaleString('en-NG')}
          note={against(s.ordersToday, s.ordersSameTimeLastWeek, (n) => n.toLocaleString('en-NG'))}
        />
        <Tile
          label="Sales today"
          value={formatCurrency(Math.round(s.salesToday))}
          note={against(s.salesToday, s.salesSameTimeLastWeek, (n) => formatCurrency(Math.round(n)))}
        />
        <Tile
          label="Trading now"
          value={String(s.venuesTradingNow)}
          note={`Ordered in the last hour · ${s.venuesOrderedToday} today · ${s.venuesActiveWeek} this week`}
        />
        <Tile label="MRR" value={formatCurrency(s.mrr)} note="Latest payment of each paying venue, per month" />
        <Tile label="Paying venues" value={String(s.payingCount)} note="Paid plan still running" />
        <Tile
          label="Using without paying"
          value={String(s.usingWithoutPayingCount)}
          note="Took orders this week on a trial, free or grandfathered plan"
        />
      </div>
      <NeedsAction items={data.attention} onOpen={onOpenOrganization} />
      <Venues venues={data.venues} onOpen={onOpenOrganization} />
    </div>
  )
}
