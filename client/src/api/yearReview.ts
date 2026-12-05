import apiClient from './client'
import type { ApiResponse } from '@/types'

export interface OwnerReview {
  year: number
  /** Set when the restaurant started part-way through the year (YYYY-MM-DD). */
  startedOn: string | null
  totals: { orders: number; sales: number; averageOrder: number }
  previous: { orders: number; sales: number } | null
  bestMonth: { month: number; name: string; orders: number; sales: number } | null
  topWeekday: { name: string; orders: number } | null
  peakHour: number | null
  biggestDay: { day: string; orders: number; sales: number } | null
  topMeal: { name: string; quantity: number } | null
  topDrink: { name: string; quantity: number } | null
  topItems: { name: string; quantity: number }[]
  riser: { name: string; from: number; to: number } | null
  customers: { identified: number; newThisYear: number; regulars: number; topRegulars: { name: string; visits: number }[] }
  team: { name: string; orders: number }[]
}

export interface OwnerYearReview {
  year: number
  restaurant: { name: string; logo: string | null }
  currency: string
  /** Null when there are too few orders in the year to tell a story. */
  review: OwnerReview | null
}

export const yearReviewApi = {
  get: async (year?: number): Promise<OwnerYearReview> => {
    const response = await apiClient.get<ApiResponse<OwnerYearReview>>('/year-in-review', { params: year ? { year } : undefined })
    return response.data.data
  },
}
