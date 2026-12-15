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
  /** The diner agreed to be messaged. */
  hasConsent: boolean
  sendStatus: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED' | null
  sentAt: string | null
  sendError: string | null
  /** When they reached the second card; null if they never opened it. */
  openedAt: string | null
  finished: boolean
  shared: boolean
}

// How regulars use their review. Counts only, never a person or an amount.
export interface WrappedFunnel {
  links: number
  sent: number
  opened: number
  openedOfSent: number
  finished: number
  shared: number
  replayed: number
  brandClicked: number
  brandClicks: number
  /** Pictures shared, by card key, most shared first. */
  cardShares: { card: string; shares: number }[]
  /** People who opened it but left before the end, by the card they were on (1 = first). */
  leftAt: { card: number; diners: number }[]
}

export interface WrappedPlatformSummary {
  year: number
  restaurantsEnabled: number
  totals: WrappedFunnel
  restaurants: ({ organizationId: string; name: string; isTestAccount: boolean } & WrappedFunnel)[]
}

export type WrappedEventType = 'card' | 'finish' | 'share' | 'card_share' | 'replay' | 'brand'

// What "Send to all" would do right now.
export interface WrappedSendPreview {
  year: number
  /** False until the WhatsApp template is approved and switched on. */
  sendingEnabled: boolean
  /** Demo and test businesses never message customers. */
  testAccount: boolean
  ready: number
  queued: number
  alreadySent: number
  noPhone: number
  noConsent: number
  revoked: number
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
  getSendPreview: async (): Promise<WrappedSendPreview> => {
    const response = await apiClient.get<ApiResponse<WrappedSendPreview>>('/wrapped/send/preview')
    return response.data.data
  },
  sendAll: async (): Promise<{ year: number; queued: number }> => {
    const response = await apiClient.post<ApiResponse<{ year: number; queued: number }>>('/wrapped/send/all', {})
    return response.data.data
  },
  sendOne: async (customerId: string) => {
    const response = await apiClient.post<ApiResponse<{ customerId: string; status: 'SENT' }>>(`/wrapped/customers/${customerId}/send`, {})
    return response.data.data
  },
  sendTest: async (customerId: string, phone: string) => {
    const response = await apiClient.post<ApiResponse<{ customerId: string; sentTo: 'you' }>>(`/wrapped/customers/${customerId}/send-test`, { phone })
    return response.data.data
  },
  getAnalytics: async (): Promise<WrappedFunnel & { year: number }> => {
    const response = await apiClient.get<ApiResponse<WrappedFunnel & { year: number }>>('/wrapped/analytics')
    return response.data.data
  },
  setRevoked: async (customerId: string, revoked: boolean) => {
    const response = await apiClient.post<ApiResponse<{ customerId: string; revoked: boolean }>>(`/wrapped/customers/${customerId}/revoke`, { revoked })
    return response.data.data
  },
}

export interface WrappedReply {
  id: string
  body: string
  intent: string | null
  messageType: string
  receivedAt: string
  phone: string
  restaurant: string
}

export const platformWrappedApi = {
  getSummary: async (): Promise<WrappedPlatformSummary> => {
    const response = await apiClient.get<ApiResponse<WrappedPlatformSummary>>('/platform/wrapped/summary')
    return response.data.data
  },
  getReplies: async (): Promise<WrappedReply[]> => {
    const response = await apiClient.get<ApiResponse<WrappedReply[]>>('/platform/wrapped/replies')
    return response.data.data
  },
}

export const publicWrappedApi = {
  // One signal from the page as the diner watches. Fire and forget: it carries the link token and a
  // card number, nothing else.
  event: async (token: string, type: WrappedEventType, card?: number, cardKey?: string): Promise<void> => {
    await apiClient.post(`/public/wrapped/${encodeURIComponent(token)}/event`, { type, ...(card === undefined ? {} : { card }), ...(cardKey ? { cardKey } : {}) })
  },
  get: async (token: string): Promise<PublicWrapped> => {
    const response = await apiClient.get<ApiResponse<PublicWrapped>>(`/public/wrapped/${encodeURIComponent(token)}`)
    return response.data.data
  },
}
