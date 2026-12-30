import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, Users, Utensils, Share2 } from 'lucide-react'
import { ReceiptTextIcon } from '@hugeicons/core-free-icons'
import { AreaChart, Area, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Header } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, DropdownPanel, DatePicker, EmptyState, Button } from '@/components/ui'
import { posDashboardApi, organizationsApi } from '@/api'
import { YearInReviewBanner } from '@/components/YearInReviewBanner'
import type { ReportPeriod } from '@/api/reports'
import { REPORT_PERIOD_OPTIONS as periodOptions } from '@/lib/reportPeriods'
import { formatBillTotal, formatUsd } from '@/lib/usd'
import { formatCurrency, formatPaymentMethod, normalizePhoneForWhatsApp, cn } from '@/lib/utils'

export function PosDashboardPage() {
  // The "All businesses" page links here with the period it was showing
  const [searchParams] = useSearchParams()
  const [period, setPeriod] = useState<ReportPeriod>(
    () => periodOptions.find((opt) => opt.value === searchParams.get('period'))?.value ?? 'TODAY',
  )
  const [startDate, setStartDate] = useState(() => searchParams.get('startDate') ?? '')
  const [endDate, setEndDate] = useState(() => searchParams.get('endDate') ?? '')
  const [dropdownOpen, setDropdownOpen] = useState(false)

  const filters =
    period === 'CUSTOM' ? { period, startDate: startDate || undefined, endDate: endDate || undefined } : { period }

  const { data: summary } = useQuery({
    queryKey: ['pos-dashboard', 'summary', period, startDate, endDate],
    queryFn: () => posDashboardApi.getSummary(filters),
    refetchInterval: 15_000,
  })

  const { data: trend } = useQuery({
    queryKey: ['pos-dashboard', 'trend', period, startDate, endDate],
    queryFn: () => posDashboardApi.getTrend(filters),
    refetchInterval: 15_000,
  })

  const { data: organization } = useQuery({
    queryKey: ['organization'],
    queryFn: () => organizationsApi.getCurrent(),
  })

  const activeOption = periodOptions.find((opt) => opt.value === period)
  const change = summary?.sales.change ?? null

  const breakdown = summary?.orderBreakdown
  // "Open" is a live snapshot of what's currently open, not scoped to the selected period (it has
  // no closedAt to bucket by) — showing it next to e.g. Last Month's numbers would misleadingly
  // imply it's last month's open orders, so it only makes sense alongside Today.
  const showOpen = period === 'TODAY'
  // The Sales card's lines come from the server's paymentBreakdown (see PosDashboardSummary):
  // Sales = Paid + Other, money actually received. Complimentary and Owed sit outside it.
  const pay = summary?.paymentBreakdown
  const owedAmount = pay?.owed.amount ?? 0
  const complimentaryAmount = pay?.complimentary.amount ?? 0
  const closedCount = (breakdown?.closedPaid.count ?? 0) + (breakdown?.closedUnpaid.count ?? 0)
  const closedValue = (breakdown?.closedPaid.amount ?? 0) + (breakdown?.closedUnpaid.amount ?? 0)
  const totalOrders = showOpen ? (breakdown?.total ?? 0) : closedCount
  const totalValue = showOpen ? closedValue + (breakdown?.open.amount ?? 0) : closedValue
  // Optional so the page still renders against an API that hasn't been updated yet.
  const usdClosed = summary?.usd?.total ?? 0
  const usdOpen = showOpen ? (summary?.usd?.openTotal ?? 0) : 0
  const usdOrders = summary?.usd?.orderCount ?? 0
  const salesBarSegments = [
    { label: 'Paid', amount: pay?.paid.amount ?? 0, color: 'bg-success' },
    { label: 'Other', amount: pay?.other.amount ?? 0, color: 'bg-sky-500' },
    { label: 'Complimentary', amount: complimentaryAmount, color: 'bg-violet-500' },
    { label: 'On credit', amount: owedAmount, color: 'bg-amber-500' },
    ...(showOpen ? [{ label: 'Open', amount: breakdown?.open.amount ?? 0, color: 'bg-slate-400' }] : []),
  ]
  const salesBarTotal = salesBarSegments.reduce((sum, s) => sum + s.amount, 0) || 1
  const paidPct = totalOrders > 0 ? (breakdown!.closedPaid.count / totalOrders) * 100 : 0
  const unpaidPct = totalOrders > 0 ? (breakdown!.closedUnpaid.count / totalOrders) * 100 : 0
  const openPct = showOpen && totalOrders > 0 ? (breakdown!.open.count / totalOrders) * 100 : 0

  // Settings stores this as a comma-separated list so a manager can send to more than one
  // number (e.g. two owners) — split/trim/dedupe-empty here rather than at the settings layer,
  // since every other consumer of the raw field (the nightly cron) needs the same parsing.
  const ownerPhones = (organization?.ownerWhatsappPhone ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
  const [shareDropdownOpen, setShareDropdownOpen] = useState(false)

  const shareSummary = (rawPhone: string) => {
    if (!summary) return
    const phone = normalizePhoneForWhatsApp(rawPhone)
    if (!phone) return

    const lines = [
      `📊 *Sales Summary — ${activeOption?.label}*`,
      ``,
      // Full value of everything sold in this period (paid + still-owed) — NOT summary.sales.total,
      // which is only actual payments received and silently excludes any still-unpaid order.
      `Total Sales: *${formatCurrency(closedValue)}*`,
      `Paid: ${formatCurrency((pay?.paid.amount ?? 0) + (pay?.other.amount ?? 0))}`,
      `On credit: ${formatCurrency(owedAmount)}`,
      ...(complimentaryAmount > 0 ? [`Complimentary: ${formatCurrency(complimentaryAmount)}`] : []),
      ...(usdClosed > 0 ? [`US dollar items: ${formatUsd(usdClosed)}`] : []),
      ``,
      `${totalOrders} orders total`,
    ]
    const text = lines.join('\n')
    window.open(`https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`, '_blank')
  }

  const handleShareClick = () => {
    if (ownerPhones.length === 0) {
      toast.error('No WhatsApp number on file', {
        description: "Add the boss's WhatsApp number in Settings → Organization to enable this.",
      })
      return
    }
    if (ownerPhones.length === 1) {
      shareSummary(ownerPhones[0])
      return
    }
    setShareDropdownOpen((open) => !open)
  }

  const periodFilter = (
    <div className="flex items-center gap-2">
      <div className="relative inline-block text-left w-full sm:w-auto">
        <Button variant="outline" size="sm" onClick={handleShareClick} className="w-full sm:w-auto">
          <Share2 className="h-3.5 w-3.5" />
          Send via WhatsApp
        </Button>
        <DropdownPanel
          isOpen={shareDropdownOpen}
          onClose={() => setShareDropdownOpen(false)}
          align="right"
          widthClass="w-full sm:w-56"
          zIndexClass="z-20"
        >
          {ownerPhones.map((phone) => (
            <button
              key={phone}
              onClick={() => {
                shareSummary(phone)
                setShareDropdownOpen(false)
              }}
              className="w-full text-left px-4 py-2.5 text-xs font-semibold text-foreground hover:bg-muted/50 transition-colors block"
            >
              {phone}
            </button>
          ))}
        </DropdownPanel>
      </div>
      <div className="relative inline-block text-left w-full sm:w-auto">
        <button
          onClick={() => setDropdownOpen(!dropdownOpen)}
          className="h-11 px-4 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted/50 transition-all flex items-center justify-between gap-2.5 min-w-[150px] w-full sm:w-auto"
        >
          <span>{activeOption?.label}</span>
          <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', dropdownOpen && 'rotate-180')} />
        </button>
        <DropdownPanel isOpen={dropdownOpen} onClose={() => setDropdownOpen(false)} align="right" widthClass="w-full sm:w-48" zIndexClass="z-20">
          {periodOptions.map((opt) => (
            <button
              key={opt.value}
              onClick={() => {
                setPeriod(opt.value)
                setDropdownOpen(false)
              }}
              className={cn(
                'w-full text-left px-4 py-2.5 text-xs font-semibold transition-colors block',
                period === opt.value ? 'bg-primary/5 text-primary' : 'text-foreground hover:bg-muted/50',
              )}
            >
              {opt.label}
            </button>
          ))}
        </DropdownPanel>
      </div>
      {period === 'CUSTOM' && (
        <>
          <DatePicker value={startDate} onChange={setStartDate} className="w-36" align="right" />
          <DatePicker value={endDate} onChange={setEndDate} className="w-36" align="right" />
        </>
      )}
    </div>
  )

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Header
        title="Dashboard"
        description="Sales, top items, and waiter performance for your restaurant"
        action={periodFilter}
      />

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <YearInReviewBanner />
        <div className="mb-8 grid gap-4 grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4 sm:p-8">
              <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sales</p>
              <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-foreground tabular-nums">
                {formatCurrency(summary?.sales.total ?? 0)}
              </p>
              {usdClosed > 0 && (
                <p className="text-xs sm:text-base font-semibold text-foreground tabular-nums">
                  + {formatUsd(usdClosed)} <span className="text-[9px] sm:text-[10px] font-medium text-muted-foreground">US dollar items</span>
                </p>
              )}
              <div className="mt-1.5 sm:mt-2 flex items-center gap-1.5">
                <span className="text-[9px] sm:text-[10px] font-medium text-muted-foreground bg-muted px-1.5 sm:px-2 py-0.5 rounded-full">
                  {summary?.sales.paymentCount ?? 0} payments
                </span>
                {change !== null && period !== 'CUSTOM' && (
                  <span
                    className={cn(
                      'text-[9px] font-bold flex items-center gap-0.5 px-1.5 py-0.5 rounded-full',
                      change >= 0 ? 'text-emerald-700 bg-emerald-50' : 'text-rose-600 bg-rose-50',
                    )}
                  >
                    {change >= 0 ? <ArrowUpRight className="h-2.5 w-2.5" /> : <ArrowDownRight className="h-2.5 w-2.5" />}
                    {Math.abs(change).toFixed(0)}%
                  </span>
                )}
              </div>
              <div
                className="mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
                title={salesBarSegments.map((s) => `${s.label} ${formatCurrency(s.amount)}`).join(' · ')}
              >
                {salesBarSegments.map(
                  (s) => s.amount > 0 && <div key={s.label} className={cn('h-full', s.color)} style={{ width: `${(s.amount / salesBarTotal) * 100}%` }} />,
                )}
              </div>
              <div className="mt-2 space-y-1 text-[9px] sm:text-[10px] font-medium text-muted-foreground">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
                    Paid ({pay?.paid.count ?? 0})
                  </span>
                  <span className="tabular-nums text-foreground">{formatCurrency(pay?.paid.amount ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between gap-2" title="Payments on types that aren't cash, card, transfer, wallet or complimentary">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                    Other ({pay?.other.count ?? 0})
                  </span>
                  <span className="tabular-nums text-foreground">{formatCurrency(pay?.other.amount ?? 0)}</span>
                </div>
                <div className="flex items-center justify-between gap-2" title="Settled with a complimentary payment type — not counted in sales">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-500" />
                    Complimentary ({pay?.complimentary.count ?? 0})
                  </span>
                  <span className="tabular-nums text-foreground">{formatCurrency(complimentaryAmount)}</span>
                </div>
                <div
                  className="flex items-center justify-between gap-2"
                  title="Credit given in this period: the unpaid part of bills closed unpaid, plus wallet charges past a customer's balance. It is counted when given, so it does not go down when customers pay back. For what customers owe now, see the line at the bottom."
                >
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                    On credit
                  </span>
                  <span className="tabular-nums text-foreground">{formatCurrency(owedAmount)}</span>
                </div>
                {(pay?.owed.onWalletCredit ?? 0) > 0 && (
                  <div
                    className="flex items-center justify-between gap-2"
                    title="Orders marked paid by charging a customer's wallet past its balance, so the customer owes it"
                  >
                    <span className="flex items-center gap-1 pl-2.5">incl. wallet credit</span>
                    <span className="tabular-nums text-foreground">{formatCurrency(pay?.owed.onWalletCredit ?? 0)}</span>
                  </div>
                )}
                {showOpen && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                      Open ({breakdown?.open.count ?? 0})
                    </span>
                    <span className="tabular-nums text-foreground">{formatBillTotal(breakdown?.open.amount ?? 0, usdOpen)}</span>
                  </div>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-[9px] sm:text-[10px] font-bold text-foreground">
                <span>{totalOrders} orders total</span>
                <span className="tabular-nums">{formatBillTotal(totalValue, usdClosed + usdOpen)}</span>
              </div>
              {(summary?.outstandingNow.total ?? 0) > 0 && (
                <div
                  className="mt-1.5 flex items-center justify-between gap-2 text-[9px] sm:text-[10px] text-muted-foreground"
                  title={`Unpaid bills ${formatCurrency(summary?.outstandingNow.unpaidBills.amount ?? 0)} + customer wallet debt ${formatCurrency(summary?.outstandingNow.walletDebt.amount ?? 0)}. Everything not yet settled, after repayments, so it stays the same whichever period you pick.`}
                >
                  <span>Customers owe us now</span>
                  <span className="tabular-nums font-semibold text-foreground">{formatCurrency(summary?.outstandingNow.total ?? 0)}</span>
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-8">
              <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground">Orders</p>
              <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-foreground tabular-nums">
                {totalOrders}
              </p>
              <div
                className="mt-2 sm:mt-3 flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
                title={
                  `${breakdown?.closedPaid.count ?? 0} paid · ${breakdown?.closedUnpaid.count ?? 0} unpaid` +
                  (showOpen ? ` · ${breakdown?.open.count ?? 0} open` : '')
                }
              >
                {paidPct > 0 && <div className="h-full bg-success" style={{ width: `${paidPct}%` }} />}
                {unpaidPct > 0 && <div className="h-full bg-amber-500" style={{ width: `${unpaidPct}%` }} />}
                {openPct > 0 && <div className="h-full bg-slate-400" style={{ width: `${openPct}%` }} />}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] sm:text-[10px] font-medium text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />
                  {breakdown?.closedPaid.count ?? 0} paid
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  {breakdown?.closedUnpaid.count ?? 0} unpaid
                  {!!breakdown?.closedUnpaid.outstanding && ` (${formatCurrency(breakdown.closedUnpaid.outstanding)})`}
                </span>
                {showOpen && (
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                    {breakdown?.open.count ?? 0} open
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-8">
              <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground">Avg Order Value</p>
              <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-foreground tabular-nums">
                {formatCurrency(summary?.avgOrderValue ?? 0)}
              </p>
              {usdOrders > 0 && (
                <p className="mt-1 text-[9px] sm:text-[10px] font-medium text-muted-foreground tabular-nums">
                  <span className="font-semibold text-foreground">{formatUsd(usdClosed / usdOrders)}</span> avg on {usdOrders} dollar {usdOrders === 1 ? 'order' : 'orders'}
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 sm:p-8">
              <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground">Top Method</p>
              <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-foreground truncate">
                {summary?.byPaymentMethod && summary.byPaymentMethod.length > 0
                  ? formatPaymentMethod(summary.byPaymentMethod[0].method)
                  : '—'}
              </p>
            </CardContent>
          </Card>
        </div>

        {trend?.daily && trend.daily.length > 0 && (
          <Card className="mb-8">
            <CardHeader className="p-6 pb-2">
              <CardTitle className="text-base font-bold text-foreground flex items-center justify-between">
                <span>Sales Trend</span>
                <span className="text-xs font-semibold text-muted-foreground">{activeOption?.label}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 pt-2">
              {trend.daily.length > 1 ? (
                <ResponsiveContainer width="100%" height={160}>
                  <AreaChart data={trend.daily} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id="posSalesGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0037b0" stopOpacity={0.15} />
                        <stop offset="95%" stopColor="#0037b0" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      formatter={(v: any) => [formatCurrency(v ?? 0), 'Sales']}
                      contentStyle={{ borderRadius: 12, border: '1px solid #eef4ff', fontSize: 12 }}
                    />
                    <Area type="monotone" dataKey="total" stroke="#0037b0" strokeWidth={2} fill="url(#posSalesGrad)" dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-[160px] flex-col items-center justify-center text-center">
                  <p className="text-sm font-semibold text-foreground">{formatCurrency(trend.daily[0].total)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Not enough data yet for a trend — check back later.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="p-8 pb-4">
              <CardTitle className="flex items-center gap-2.5 text-base font-semibold text-foreground">
                <TrendingUp className="h-5 w-5 text-muted-foreground" />
                Top Selling Items
              </CardTitle>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              {summary?.topItems && summary.topItems.length > 0 ? (
                <div className="space-y-3">
                  {summary.topItems.map((item) => (
                    <Link
                      key={item.id}
                      to={item.menuItemId ? `/pos/menu/${item.menuItemId}` : '/inventory'}
                      className="flex items-center justify-between p-3 rounded-2xl bg-muted/50 hover:bg-muted"
                    >
                      <div>
                        <p className="text-sm font-semibold text-foreground">{item.name}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{item.quantity} sold</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground tabular-nums">{formatCurrency(item.revenue)}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState icon={ReceiptTextIcon} title="No sales yet" description="Top items will appear once orders close in this period." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-8 pb-4">
              <CardTitle className="flex items-center gap-2.5 text-base font-semibold text-foreground">
                <Users className="h-5 w-5 text-muted-foreground" />
                Top Staff
              </CardTitle>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              {summary?.topStaff && summary.topStaff.length > 0 ? (
                <div className="space-y-3">
                  {summary.topStaff.map((w) => (
                    <Link
                      key={w.id}
                      to={`/pos/waiters/${w.id}`}
                      className="flex items-center justify-between p-3 rounded-2xl bg-muted/50 hover:bg-muted"
                    >
                      <div>
                        <p className="text-sm font-semibold text-foreground">{w.name}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{w.orders} orders</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground tabular-nums">{formatCurrency(Math.round(w.revenue))}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState icon={ReceiptTextIcon} title="No orders yet" description="Top staff will appear once orders close in this period." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-8 pb-4">
              <CardTitle className="flex items-center gap-2.5 text-base font-semibold text-foreground">
                <TrendingDown className="h-5 w-5 text-muted-foreground" />
                Sales by Payment Method
              </CardTitle>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              {summary?.byPaymentMethod && summary.byPaymentMethod.length > 0 ? (
                <div className="space-y-3">
                  {summary.byPaymentMethod.map((m) => (
                    <div key={m.method} className="flex items-center justify-between p-3 rounded-2xl bg-muted/50">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{formatPaymentMethod(m.method)}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{m.count} payments</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground tabular-nums">{formatCurrency(Math.round(m.total))}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={ReceiptTextIcon} title="No payments yet" description="Payment breakdown will appear once sales come in." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="p-8 pb-4">
              <CardTitle className="flex items-center gap-2.5 text-base font-semibold text-foreground">
                <Utensils className="h-5 w-5 text-muted-foreground" />
                Sales by Order Type
              </CardTitle>
            </CardHeader>
            <CardContent className="p-8 pt-0">
              {summary?.byOrderType && summary.byOrderType.length > 0 ? (
                <div className="space-y-3">
                  {summary.byOrderType.map((s) => (
                    <div key={s.type} className="flex items-center justify-between p-3 rounded-2xl bg-muted/50">
                      <div>
                        <p className="text-sm font-semibold text-foreground">{s.type}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{s.count} orders</p>
                      </div>
                      <span className="text-sm font-semibold text-foreground tabular-nums">{formatCurrency(Math.round(s.total))}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={ReceiptTextIcon} title="No orders yet" description="Order type breakdown will appear once orders close in this period." />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
