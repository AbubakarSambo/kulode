import apiClient from './client'
import type { ApiResponse } from '@/types'
import type { ReportFilters } from './reports'

export interface GroupSalesFigures {
  sales: { total: number; change: number; paymentCount: number }
  closedOrders: number
  // What's open right now, whatever period is selected
  open: { count: number; amount: number }
  paid: number
  other: number
  complimentary: number
  owed: number
  // US dollar items, not part of any naira figure above. Missing from an older API.
  usd?: { total: number; openTotal: number }
}

export interface GroupDashboardSummary {
  totals: GroupSalesFigures & { failedCount: number }
  // `summary` is null when that business's figures couldn't be loaded
  businesses: { organizationId: string; organizationName: string; summary: GroupSalesFigures | null }[]
}

export const groupDashboardApi = {
  getSummary: async (filters: ReportFilters = {}): Promise<GroupDashboardSummary> => {
    const response = await apiClient.get<ApiResponse<GroupDashboardSummary>>('/group-dashboard/summary', { params: filters })
    return response.data.data
  },
}
