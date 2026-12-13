import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, Select } from '@/components/ui'
import { yearReviewApi } from '@/api'
import { StoryPlayer } from '@/pages/wrapped/StoryPlayer'
import { formatCompactCurrency, formatCurrency } from '@/lib/utils'
import { buildOwnerSlides, changeLine } from './ownerSlides'

const thisYear = new Date().getFullYear()
// Until the end of February the year just ended is the one an owner wants to see.
const defaultYear = new Date().getMonth() <= 1 ? thisYear - 1 : thisYear

function Stat({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div>
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

// The restaurant's own look back at its year. Behind sign-in and for admins only: it shows sales and the
// team's order counts. The pictures people share from it leave sales out unless they switch it on.
export function OwnerYearReviewPage() {
  const [year, setYear] = useState(defaultYear)
  const [includeSales, setIncludeSales] = useState(false)
  const [playing, setPlaying] = useState(false)
  const { data, isLoading, isError } = useQuery({ queryKey: ['year-in-review', year], queryFn: () => yearReviewApi.get(year) })
  const years = [thisYear, thisYear - 1, thisYear - 2]
  const r = data?.review ?? null

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header title="Your year in review" description="A look back at your restaurant's year" />
      <div className="flex-1 space-y-4 overflow-auto p-4 sm:p-6">
        <div className="max-w-xs">
          <label className="mb-1 block text-sm font-medium" htmlFor="yir-year">
            Year
          </label>
          <Select id="yir-year" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {isError && <p className="text-sm text-destructive">Could not load your year in review. Try again.</p>}

        {data && !r && (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">
              There aren&apos;t enough orders in {year} to put a year in review together yet. It needs at least 30 closed orders.
            </CardContent>
          </Card>
        )}

        {data && r && (
          <>
            <Card>
              <CardContent className="space-y-4 p-4">
                <p className="font-medium">{data.restaurant.name}, {year}</p>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Stat label="Orders" value={r.totals.orders.toLocaleString('en-US')} note={changeLine(r.totals.orders, r.previous?.orders, year)} />
                  <Stat label="Sales" value={formatCompactCurrency(r.totals.sales)} note={changeLine(r.totals.sales, r.previous?.sales, year)} />
                  <Stat label="Average order" value={formatCurrency(Math.round(r.totals.averageOrder))} />
                  <Stat label="Regulars" value={String(r.customers.regulars)} note={`${r.customers.newThisYear} new this year`} />
                </div>
                <Button onClick={() => setPlaying(true)}>Watch your year</Button>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-2 p-4">
                <p className="font-medium">Sharing</p>
                <p className="text-sm text-muted-foreground">
                  Each card has a share button that makes a picture for WhatsApp or Instagram. Pictures never include guests&apos; or team members&apos; names.
                </p>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-gray-300" checked={includeSales} onChange={(e) => setIncludeSales(e.target.checked)} />
                  <span>Include sales in the pictures I share</span>
                </label>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {playing && data && r && (
        <StoryPlayer
          slides={buildOwnerSlides(r, { restaurant: data.restaurant.name, includeSales })}
          title={`${data.restaurant.name}, ${year} in review`}
          restaurant={data.restaurant}
          year={year}
          onClose={() => setPlaying(false)}
        />
      )}
    </div>
  )
}
