import apiClient from './client'
import type { ApiResponse } from '@/types'

export interface MenuDish {
  id: string
  name: string
  description: string | null
  price: number
  imageUrl: string | null
}

export interface PublicMenu {
  restaurant: { name: string; logo: string | null; phone: string | null; address: string | null }
  open: boolean
  opensAt: string
  closesAt: string
  pickupEnabled: boolean
  deliveryEnabled: boolean
  deliveryFee: number
  /** When set, the guest picks one and pays its price instead of deliveryFee */
  deliveryAreas?: { id: string; name: string; price: number }[]
  /** Takeout packs are added to every order, so the page says so */
  takeoutPacks?: boolean
  categories: { id: string; name: string; items: MenuDish[] }[]
}

export type Fulfilment = 'PICKUP' | 'DELIVERY'

export interface CheckoutRequest {
  clientRequestId: string
  name: string
  phone: string
  fulfilment: Fulfilment
  address?: string
  deliveryAreaId?: string
  notes?: string
  source?: string
  items: { menuItemId: string; quantity: number }[]
}

export interface CheckoutSummary {
  reference: string
  paymentUrl: string
  subtotal: number
  /** Part of subtotal: takeout packs added for the guest */
  packsAmount?: number
  vatAmount: number
  entertainmentTaxAmount: number
  serviceChargeAmount: number
  deliveryFee: number
  total: number
  processingFee: number
  amountToPay: number
}

export interface OnlineOrderStatus {
  status: 'AWAITING_PAYMENT' | 'PAID' | 'EXPIRED' | 'NEEDS_REVIEW'
  fulfilment: Fulfilment
  total: number
  amountCharged: number
  restaurant: string
  restaurantPhone: string | null
  slug: string
  orderCode: string | null
}

export interface OnlineOrderingSettings {
  enabled: boolean
  pickupEnabled: boolean
  deliveryEnabled: boolean
  deliveryFee: number
  opensAt: string
  closesAt: string
  applyServiceCharge: boolean
  alertPhone: string | null
  /** Menu item added once per portion on every online order; null charges no packs */
  defaultTakeoutPackId?: string | null
}

export interface OnlineOrderingConfig {
  slug: string
  paystackReady: boolean
  serviceChargeAvailable: boolean
  settings: OnlineOrderingSettings | null
}

export interface DeskOrder {
  id: string
  orderId: string | null
  code: string | null
  fulfilment: Fulfilment
  customerName: string
  customerPhone: string
  address: string | null
  deliveryAreaName: string | null
  notes: string | null
  source: string | null
  items: { name: string; quantity: number; notes: string | null }[]
  total: number
  paidAmount: number
  paidAt: string | null
  acceptedAt: string | null
  readyAt: string | null
  reviewReason: string | null
  reference: string
  refundRequestedAt?: string | null
  refundError?: string | null
}

const desk = '/online-ordering/orders'

const act = async (id: string, action: 'accept' | 'ready' | 'decline', body?: { reason?: string }) =>
  (await apiClient.post<ApiResponse<{ notified: boolean }>>(`${desk}/${id}/${action}`, body)).data.data

export const onlineOrderDeskApi = {
  summary: async () =>
    (await apiClient.get<ApiResponse<{ enabled: boolean; waiting: number; inProgress: number; refunds: number }>>(`${desk}/summary`))
      .data.data,
  list: async () => (await apiClient.get<ApiResponse<{ active: DeskOrder[]; refunds: DeskOrder[] }>>(desk)).data.data,
  accept: (id: string) => act(id, 'accept'),
  ready: (id: string) => act(id, 'ready'),
  decline: (id: string, reason?: string) => act(id, 'decline', { reason }),
  refunded: async (id: string) => {
    await apiClient.post(`${desk}/${id}/refunded`)
  },
}

const base = '/public/online-ordering'

export const onlineOrderingApi = {
  getMenu: async (slug: string) =>
    (await apiClient.get<ApiResponse<PublicMenu>>(`${base}/${encodeURIComponent(slug)}/menu`)).data.data,
  checkout: async (slug: string, body: CheckoutRequest) =>
    (await apiClient.post<ApiResponse<CheckoutSummary>>(`${base}/${encodeURIComponent(slug)}/checkout`, body)).data.data,
  getStatus: async (reference: string) =>
    (await apiClient.get<ApiResponse<OnlineOrderStatus>>(`${base}/orders/${encodeURIComponent(reference)}`)).data.data,
  /** Asks the server to check this payment with Paystack now, rather than waiting for the webhook. */
  verify: async (reference: string) => {
    await apiClient.get(`/paystack/verify/${encodeURIComponent(reference)}`)
  },
  getSettings: async () => (await apiClient.get<ApiResponse<OnlineOrderingConfig>>('/online-ordering/settings')).data.data,
  saveSettings: async (body: OnlineOrderingSettings) => {
    await apiClient.put('/online-ordering/settings', body)
  },
}
