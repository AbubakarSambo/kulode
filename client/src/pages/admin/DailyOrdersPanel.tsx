import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ResponsiveContainer, BarChart, Bar, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { Card } from '@/components/ui'
import { platformApi } from '@/api/platform'

const RANGES = [14, 30]

/** `day` is already a Lagos business date, so format it as UTC to stop the browser shifting it. */
const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })

function Change({ current, previous }: { current: number; previous: number }) {
  const diff = current - previous
  if (diff === 0) return <span className="text-slate-400">0</span>
  return (
    <span className={diff > 0 ? 'text-emerald-700' : 'text-red-600'}>
      {diff > 0 ? '+' : '−'}
      {Math.abs(diff)}
      {previous > 0 && <span className="ml-1 text-[10px] opacity-70">{Math.round((diff / previous) * 100)}%</span>}
    </span>
  )
}

/**
 * New orders per restaurant per day. Changes compare the last full day (yesterday) with the day
 * before and with the same weekday a week earlier — today is still filling up, so it isn't compared.
 */
export function DailyOrdersPanel() {
  const [range, setRange] = useState(RANGES[0])
  const { data, isLoading, isError } = useQuery({
    queryKey: ['platform', 'daily-orders', range],
    queryFn: () => platformApi.getDailyOrders(range),
  })

  const today = data ? data.days.length - 1 : 0
  const yesterday = today - 1
  const rows = data
    ? [...data.organizations].sort(
        (a, b) => b.counts[yesterday] - a.counts[yesterday] || a.name.localeCompare(b.name),
      )
    : []

  const summaryCells = (counts: number[]) => (
    <>
      <td className="px-3 py-2 text-right font-semibold">{counts[today]}</td>
      <td className="px-3 py-2 text-right font-semibold">{counts[yesterday]}</td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        <Change current={counts[yesterday]} previous={counts[yesterday - 1]} />
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap">
        <Change current={counts[yesterday]} previous={counts[yesterday - 7]} />
      </td>
    </>
  )

  return (
    <Card className="border-0 shadow-[0px_12px_32px_rgba(0,55,176,0.04)] rounded-3xl bg-white p-6 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#121c28]">New Orders per Day</h3>
          <p className="text-[11px] text-[#434655]">
            Business days, 5am to 5am Lagos. Excludes cancelled and merged orders, test accounts and demo restaurants.
          </p>
        </div>
        <div className="flex gap-1">
          {RANGES.map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={range === days}
              onClick={() => setRange(days)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                range === days ? 'bg-[#0037b0] text-white' : 'bg-[#f8f9ff] text-[#434655]'
              }`}
            >
              {days} days
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <p className="py-8 text-center text-xs font-semibold text-slate-500">Loading daily orders...</p>
      ) : isError || !data ? (
        <p className="py-8 text-center text-xs font-semibold text-red-600">Couldn't load daily orders.</p>
      ) : (
        <>
          <div className="h-48 w-full mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.days.map((day, i) => ({ day, orders: data.totals[i] }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#c4c5d7" opacity={0.15} />
                <XAxis
                  dataKey="day"
                  stroke="#434655"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(day: string) => formatDay(day, { day: 'numeric', month: 'short' })}
                />
                <YAxis stroke="#434655" fontSize={10} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', fontSize: '11px', color: '#121c28' }}
                  labelFormatter={(day) =>
                    `${formatDay(String(day), { weekday: 'short', day: 'numeric', month: 'short' })}${
                      day === data.days[today] ? ' (so far)' : ''
                    }`
                  }
                />
                <Bar dataKey="orders" name="New orders" radius={[4, 4, 0, 0]}>
                  {data.days.map((day, i) => (
                    <Cell key={day} fill={i === today ? '#a5b8e8' : '#0037b0'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {rows.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No orders in the last 30 days.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-xs text-[#121c28] tabular-nums">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-[#434655]">
                    <th className="sticky left-0 bg-white py-2 pr-3 text-left">Restaurant</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">Today so far</th>
                    <th className="px-3 py-2 text-right">Yesterday</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">vs day before</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">vs week before</th>
                    {data.days.map((day) => (
                      <th key={day} className="px-2 py-2 text-right whitespace-nowrap">
                        {formatDay(day, { weekday: 'short' })}
                        <br />
                        {formatDay(day, { day: 'numeric', month: 'short' })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-slate-100 font-bold">
                    <td className="sticky left-0 bg-white py-2 pr-3">All restaurants</td>
                    {summaryCells(data.totals)}
                    {data.totals.map((count, i) => (
                      <td key={data.days[i]} className="px-2 py-2 text-right">{count}</td>
                    ))}
                  </tr>
                  {rows.map((org) => (
                    <tr key={org.id} className="border-t border-slate-100">
                      <td className="sticky left-0 bg-white py-2 pr-3 max-w-40 truncate" title={org.name}>
                        {org.name}
                      </td>
                      {summaryCells(org.counts)}
                      {org.counts.map((count, i) => (
                        <td
                          key={data.days[i]}
                          className={`px-2 py-2 text-right ${count === 0 ? 'text-slate-300' : ''}`}
                        >
                          {count}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
