import apiClient from './client'
import type { ApiResponse } from '@/types'

export type WrappedTimeSlot = 'breakfast' | 'lunch' | 'afternoon' | 'dinner' | 'late-night'

export interface WrappedItem {
  name: string
  quantity: number
}

// What a diner's public page receives. Deliberately has no money field: the server never sends one.
export interface PublicWrapped {
  restaurant: { name: string; logo: string | null }
  year: number
  firstName: string
  visits: number
  /** YYYY-MM-DD */
  firstVisit: string
  topWeekday: { name: string; visits: number }
  timeSlot: WrappedTimeSlot
  peakHour: number
  topMeal: WrappedItem | null
  topDrink: WrappedItem | null
  topItems: WrappedItem[]
  longestStreakWeeks: number
  standing: { topPercent: number } | null
}

export interface WrappedSettings {
  enabled: boolean
  /** False for shops: Year in review is for restaurants. */
  available: boolean
  year: number
  links: number
  lastGeneratedAt: string | null
}

export interface WrappedLink {
  customerId: string
  name: string
  phone: string | null
  visits: number
  token: string
  revoked: boolean
}

export const wrappedApi = {
  getSettings: async (): Promise<WrappedSettings> => {
    const response = await apiClient.get<ApiResponse<WrappedSettings>>('/wrapped/settings')
    return response.data.data
  },
  setEnabled: async (enabled: boolean): Promise<WrappedSettings> => {
    const response = await apiClient.put<ApiResponse<WrappedSettings>>('/wrapped/settings', { enabled })
    return response.data.data
  },
  generate: async (): Promise<{ year: number; generated: number; customersWithOrders: number }> => {
    const response = await apiClient.post<ApiResponse<{ year: number; generated: number; customersWithOrders: number }>>('/wrapped/generate', {})
    return response.data.data
  },
  getLinks: async (): Promise<WrappedLink[]> => {
    const response = await apiClient.get<ApiResponse<WrappedLink[]>>('/wrapped/links')
    return response.data.data
  },
  setRevoked: async (customerId: string, revoked: boolean) => {
    const response = await apiClient.post<ApiResponse<{ customerId: string; revoked: boolean }>>(`/wrapped/customers/${customerId}/revoke`, { revoked })
    return response.data.data
  },
}

export const publicWrappedApi = {
  get: async (token: string): Promise<PublicWrapped> => {
    const response = await apiClient.get<ApiResponse<PublicWrapped>>(`/public/wrapped/${encodeURIComponent(token)}`)
    return response.data.data
  },
}
