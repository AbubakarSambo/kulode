import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { ArrowDownRight, ArrowUpRight, ChevronRight, Loader2 } from 'lucide-react'
import { Header } from '@/components/layout'
import { Button, Card, CardContent, DatePicker, Select } from '@/components/ui'
import { groupDashboardApi, type GroupSalesFigures } from '@/api'
import type { ReportPeriod } from '@/api/reports'
import { useSwitchOrganization } from '@/hooks'
import { useAuthStore } from '@/stores/auth'
import { REPORT_PERIOD_OPTIONS } from '@/lib/reportPeriods'
import { formatBillTotal, formatUsd } from '@/lib/usd'
import { cn, formatCurrency } from '@/lib/utils'

// Same lines, colours and meanings as the Sales card on the POS dashboard
function salesLines(figures: GroupSalesFigures, showOpen: boolean) {
  return [
    { label: 'Paid', amount: figures.paid, color: 'bg-success' },
    { label: 'Other', amount: figures.other, color: 'bg-sky-500' },
    { label: 'Complimentary', amount: figures.complimentary, color: 'bg-violet-500' },
    { label: 'Owed', amount: figures.owed, color: 'bg-amber-500' },
    // Open orders are a live figure, so they only belong next to today's numbers
    ...(showOpen ? [{ label: 'Open', amount: figures.open.amount, color: 'bg-slate-400' }] : []),
  ]
}

function SalesFigures({ figures, period, large }: { figures: GroupSalesFigures; period: ReportPeriod; large?: boolean }) {
  const showOpen = period === 'TODAY'
  const lines = salesLines(figures, showOpen)
  const barTotal = lines.reduce((sum, l) => sum + l.amount, 0) || 1
  const orders = figures.closedOrders + (showOpen ? figures.open.count : 0)
  const { change } = figures.sales
  const usdClosed = figures.usd?.total ?? 0
  const usdOpen = showOpen ? (figures.usd?.openTotal ?? 0) : 0

  return (
    <>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className={cn('font-semibold text-foreground tabular-nums', large ? 'text-3xl sm:text-4xl' : 'text-2xl')}>
          {formatCurrency(figures.sales.total)}
        </span>
        {period !== 'CUSTOM' && (
          <span
            className={cn(
              'text-[10px] font-bold flex items-center gap-0.5 px-1.5 py-0.5 rounded-full',
              change >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-600 bg-rose-50',
            )}
          >
            {change >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
            {Math.abs(change).toFixed(0)}%
          </span>
        )}
      </div>
      {usdClosed > 0 && (
        <p className={cn('font-semibold text-foreground tabular-nums', large ? 'text-base' : 'text-sm')}>
          + {formatUsd(usdClosed)} <span className="text-[10px] font-medium text-muted-foreground">US dollar items</span>
        </p>
      )}
      <div className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
        {lines.map(
          (l) => l.amount > 0 && <div key={l.label} className={cn('h-full', l.color)} style={{ width: `${(l.amount / barTotal) * 100}%` }} />,
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-muted-foreground">
        {lines.map((l) => {
          const usd = l.label === 'Open' ? usdOpen : 0
          return (
            (l.amount > 0 || usd > 0) && (
              <span key={l.label} className="flex items-center gap-1">
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', l.color)} />
                {l.label} <span className="tabular-nums text-foreground">{formatBillTotal(l.amount, usd)}</span>
              </span>
            )
          )
        })}
        <span>
          {orders} {orders === 1 ? 'order' : 'orders'}
        </span>
      </div>
    </>
  )
}

export function AllBusinessesPage() {
  const [period, setPeriod] = useState<ReportPeriod>('TODAY')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const navigate = useNavigate()
  const currentOrgId = useAuthStore((state) => state.user?.organizationId)
  const userId = useAuthStore((state) => state.user?.id)
  const switchOrg = useSwitchOrganization()

  const filters =
    period === 'CUSTOM' ? { period, startDate: startDate || undefined, endDate: endDate || undefined } : { period }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['group-dashboard', userId, period, startDate, endDate],
    queryFn: () => groupDashboardApi.getSummary(filters),
    // Slower than a single dashboard: this totals every business at once
    refetchInterval: 60_000,
  })

  // Full detail lives on that business's own dashboard, opened on the same period
  const open = (organizationId: string) => {
    const params = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => !!e[1]))
    const to = `/pos/dashboard?${params}`
    if (organizationId === currentOrgId) navigate(to)
    else switchOrg.mutate({ organizationId, to })
  }

  const businesses = data?.businesses ?? []

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header
        title="All businesses"
        description="Sales across your businesses. Select one to see its full dashboard."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-44">
              <Select
                aria-label="Period"
                value={period}
                onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
              >
                {REPORT_PERIOD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
            {period === 'CUSTOM' && (
              <>
                <DatePicker value={startDate} onChange={setStartDate} className="w-36" align="right" />
                <DatePicker value={endDate} onChange={setEndDate} className="w-36" align="right" />
              </>
            )}
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {isLoading && (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}

        {isError && !data && (
          <div className="py-16 text-center">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load your businesses.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        )}

        {data && businesses.length === 0 && (
          <p className="py-16 text-center text-sm text-muted-foreground">
            None of your businesses has a sales dashboard you can open.
          </p>
        )}

        {data && businesses.length > 0 && (
          <>
            <Card className="mb-6">
              <CardContent className="p-5 sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Total sales · {businesses.length - data.totals.failedCount}{' '}
                  {businesses.length - data.totals.failedCount === 1 ? 'business' : 'businesses'}
                </p>
                <SalesFigures figures={data.totals} period={period} large />
                {data.totals.failedCount > 0 && (
                  <p role="alert" className="mt-3 text-xs font-semibold text-amber-600">
                    Incomplete: {data.totals.failedCount} {data.totals.failedCount === 1 ? 'business' : 'businesses'} couldn&apos;t be
                    loaded and {data.totals.failedCount === 1 ? "isn't" : "aren't"} in this total.
                  </p>
                )}
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {businesses.map((business) => (
                <button
                  key={business.organizationId}
                  type="button"
                  disabled={switchOrg.isPending}
                  onClick={() => open(business.organizationId)}
                  className="rounded-[20px] border border-border bg-card p-5 text-left transition-all hover:border-primary/30 hover:shadow-[0px_8px_24px_rgba(0,55,176,0.06)] cursor-pointer disabled:cursor-wait"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-bold text-foreground">{business.organizationName}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </span>
                  {business.summary ? (
                    <SalesFigures figures={business.summary} period={period} />
                  ) : (
                    <span className="mt-2 block text-xs font-semibold text-amber-600">Couldn&apos;t load these figures.</span>
                  )}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
