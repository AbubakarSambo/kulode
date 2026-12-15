import { useQuery } from '@tanstack/react-query'
import { platformWrappedApi } from '@/api'
import type { WrappedFunnel } from '@/api'

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '-')

function Tile({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4">
      <p className="text-2xl font-semibold tabular-nums text-[#121c28]">{value}</p>
      <p className="text-sm text-[#434655]">{label}</p>
      {note && <p className="text-xs text-[#434655]">{note}</p>}
    </div>
  )
}

const row = (f: WrappedFunnel) => [f.links, f.sent, f.opened, pct(f.opened, f.sent > 0 ? f.sent : f.links), f.finished, f.shared, f.brandClicked]

// Platform admin: how Year in review is being used across every restaurant that has it on.
export function WrappedAnalyticsPanel() {
  const { data, isLoading } = useQuery({ queryKey: ['platform-wrapped-summary'], queryFn: platformWrappedApi.getSummary })

  const { data: replies } = useQuery({ queryKey: ['platform-wrapped-replies'], queryFn: platformWrappedApi.getReplies })

  if (isLoading) return <p className="text-sm text-[#434655]">Loading…</p>
  if (!data) return null
  const t = data.totals

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-[#121c28]">Year in review {data.year}</h2>
        <p className="text-sm text-[#434655]">
          {data.restaurantsEnabled} {data.restaurantsEnabled === 1 ? 'restaurant has' : 'restaurants have'} it switched on. "Opened" means the diner got past the first card.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Tile label="Links" value={t.links} />
        <Tile label="Sent on WhatsApp" value={t.sent} />
        <Tile label="Opened" value={t.opened} note={`${pct(t.opened, t.sent > 0 ? t.sent : t.links)} ${t.sent > 0 ? 'of sent' : 'of links'}`} />
        <Tile label="Watched to the end" value={t.finished} note={`${pct(t.finished, t.opened)} of opened`} />
        <Tile label="Shared" value={t.shared} />
        <Tile label="TariOne taps" value={t.brandClicked} note={t.brandClicks > t.brandClicked ? `${t.brandClicks} taps in all` : undefined} />
      </div>

      {data.restaurants.length === 0 ? (
        <p className="text-sm text-[#434655]">No restaurant has built any reviews yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl bg-white">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-[#434655]">
                {['Restaurant', 'Links', 'Sent', 'Opened', 'Open rate', 'Finished', 'Shared', 'TariOne taps'].map((h) => (
                  <th key={h} className="px-4 py-3 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.restaurants.map((r) => (
                <tr key={r.organizationId} className="border-t border-[#eef4ff]">
                  <td className="px-4 py-3 font-medium text-[#121c28]">
                    {r.name}
                    {r.isTestAccount && <span className="ml-2 rounded-full bg-[#eef4ff] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#0037b0]">Demo</span>}
                  </td>
                  {row(r).map((v, i) => (
                    <td key={i} className="px-4 py-3 tabular-nums">{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h3 className="text-base font-semibold text-[#121c28]">Replies</h3>
        <p className="mb-3 text-sm text-[#434655]">What diners wrote back after we sent their review.</p>
        {!replies || replies.length === 0 ? (
          <p className="text-sm text-[#434655]">No replies yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl bg-white">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[#434655]">
                  {['When', 'Restaurant', 'Number', 'Message'].map((h) => (
                    <th key={h} className="px-4 py-3 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {replies.map((r) => (
                  <tr key={r.id} className="border-t border-[#eef4ff]">
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums">{new Date(r.receivedAt).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</td>
                    <td className="px-4 py-3">{r.restaurant}</td>
                    <td className="px-4 py-3 tabular-nums">{r.phone}</td>
                    <td className="px-4 py-3">{r.body || `(${r.messageType})`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
