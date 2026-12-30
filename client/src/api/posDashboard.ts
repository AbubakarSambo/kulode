import apiClient from './client'
import type { ApiResponse } from '@/types'
import type { ReportFilters } from './reports'

export interface PosDashboardSummary {
  period: { startDate: string; endDate: string }
  sales: { total: number; change: number; paymentCount: number }
  orderCount: number
  // Naira sales over the orders charged in naira: dollar-only orders are left out.
  avgOrderValue: number
  // Items priced in US dollars, outside every naira figure.
  usd: { total: number; orderCount: number; dollarOnlyOrderCount: number; openTotal: number }
  orderBreakdown: {
    total: number
    closedPaid: { count: number; amount: number }
    closedUnpaid: { count: number; amount: number; outstanding: number }
    walletCredit: number
    open: { count: number; amount: number }
  }
  // The Sales card's lines. Sales = paid + other (money actually received); complimentary and owed
  // sit outside it. Counts are payments, not orders.
  paymentBreakdown: {
    paid: { count: number; amount: number }
    other: { count: number; amount: number }
    complimentary: { count: number; amount: number }
    owed: { amount: number; onWalletCredit: number }
  }
  // Live balance owed right now (unpaid bills + customer wallet debt), the same on every period.
  outstandingNow: {
    unpaidBills: { count: number; amount: number }
    walletDebt: { count: number; amount: number }
    total: number
  }
  byPaymentMethod: { method: string; total: number; count: number }[]
  byOrderType: { type: string; total: number; count: number }[]
  topItems: { id: string; menuItemId: string | null; name: string; quantity: number; revenue: number; orders: number }[]
  topStaff: { id: string; name: string; revenue: number; orders: number }[]
}

// `enabled: false` when the org hasn't turned on the takings strip (Settings → Organization) —
// the server sends no figures at all in that case.
export type TodayTakings =
  | { enabled: false }
  | {
      enabled: true
      period: { startDate: string; endDate: string }
      paid: { count: number; amount: number }
      open: { count: number; amount: number }
      total: number
    }

export interface PosDashboardTrend {
  period: { startDate: string; endDate: string }
  daily: { day: string; total: number; count: number }[]
}

function buildParams(filters: ReportFilters = {}) {
  const params = new URLSearchParams()
  if (filters.period) params.append('period', filters.period)
  if (filters.startDate) params.append('startDate', filters.startDate)
  if (filters.endDate) params.append('endDate', filters.endDate)
  return params
}

export const posDashboardApi = {
  getSummary: async (filters: ReportFilters = {}): Promise<PosDashboardSummary> => {
    const response = await apiClient.get<ApiResponse<PosDashboardSummary>>(
      `/pos-dashboard/summary?${buildParams(filters)}`,
    )
    return response.data.data
  },

  getTodayTakings: async (): Promise<TodayTakings> => {
    const response = await apiClient.get<ApiResponse<TodayTakings>>('/pos-dashboard/today')
    return response.data.data
  },

  getTrend: async (filters: ReportFilters = {}): Promise<PosDashboardTrend> => {
    const response = await apiClient.get<ApiResponse<PosDashboardTrend>>(
      `/pos-dashboard/trend?${buildParams(filters)}`,
    )
    return response.data.data
  },
}
