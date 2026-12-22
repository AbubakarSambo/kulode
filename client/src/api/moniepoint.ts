import apiClient from './client'
import type { ApiResponse } from '@/types'

export interface MoniepointStatus {
  isSetup: boolean
  businessId: string | null
  businessName: string | null
  isWebhookSubscribed: boolean
  hasWebhookSecret: boolean
}

export type MissedDelivery = 'SUCCESS' | 'PENDING' | 'FAILED' | 'NO_EVENT' | 'UNKNOWN'

export interface MissedNotifications {
  subscriptions: { endpointUrl: string | null; status: string | null }[]
  eventsRead: number
  eventsUnderstood: number
  truncated: boolean
  statementReceipts: number
  missingCount: number
  missing: { at: string; amount: number; terminalId: string; reference: string; delivery: MissedDelivery }[]
  unrecordedEventCount: number
  unrecordedEvents: { reference: string; delivery: MissedDelivery }[]
  sample: unknown
}

export interface MoniepointSetupData {
  clientId: string
  clientSecret: string
  businessId: string
}

export interface MoniepointBusiness {
  id: string
  businessName: string
}

export interface MoniepointUnreconciledTransferSenderMetadata {
  customerName?: string
  customerAccountNumber?: string
  customerBank?: string
  narration?: string
}

export interface MoniepointUnreconciledTransfer {
  id: string
  source: 'TRANSFER' | 'CARD'
  amount: string
  transactionReference: string | null
  senderMetadata: MoniepointUnreconciledTransferSenderMetadata | null
  status: 'PENDING_REVIEW' | 'RESOLVED' | 'IGNORED'
  resolutionType?: 'ORDER' | 'WALLET_TOPUP' | 'OTHER' | null
  matchReason: string
  resolvedOrder?: { id: string; source: string; total: number; table?: { name: string } | null } | null
  resolvedCustomer?: { id: string; name: string } | null
  resolvedBy?: { id: string; firstName: string; lastName: string } | null
  resolutionNotes: string | null
  createdAt: string
}

export const moniepointApi = {
  checkMissedNotifications: async (from: string, to: string): Promise<MissedNotifications> => {
    const res = await apiClient.get<ApiResponse<MissedNotifications>>('/organizations/moniepoint-missed-notifications', {
      params: { from, to },
      // Pages through Moniepoint's log, which can take a while
      timeout: 120_000,
    })
    return res.data.data
  },

  getStatus: async (): Promise<MoniepointStatus> => {
    const response = await apiClient.get<ApiResponse<MoniepointStatus>>('/organizations/moniepoint-status')
    return response.data.data
  },
  introspect: async (clientSecret: string): Promise<MoniepointBusiness[]> => {
    const response = await apiClient.post<ApiResponse<MoniepointBusiness[]>>('/organizations/moniepoint-introspect', {
      clientSecret,
    })
    return response.data.data
  },
  setup: async (data: MoniepointSetupData) => {
    const response = await apiClient.post<
      ApiResponse<{ success: boolean; businessId: string; businessName: string; businessChanged: boolean }>
    >('/organizations/setup-moniepoint', data)
    return response.data.data
  },
  disconnect: async () => {
    const response = await apiClient.delete<ApiResponse<{ success: boolean }>>('/organizations/moniepoint')
    return response.data.data
  },
  subscribeWebhook: async () => {
    const response = await apiClient.post<ApiResponse<{ id: string; endpointUrl: string; status: string }>>(
      '/organizations/moniepoint-subscribe-webhook',
    )
    return response.data.data
  },
  setWebhookSecret: async (webhookSecret: string) => {
    const response = await apiClient.post<ApiResponse<{ success: boolean }>>('/organizations/moniepoint-webhook-secret', {
      webhookSecret,
    })
    return response.data.data
  },
  listUnreconciledTransfers: async (status?: 'PENDING_REVIEW' | 'RESOLVED' | 'IGNORED'): Promise<MoniepointUnreconciledTransfer[]> => {
    const response = await apiClient.get<ApiResponse<MoniepointUnreconciledTransfer[]>>('/moniepoint-unreconciled-transfers', {
      params: status ? { status } : undefined,
    })
    return response.data.data
  },
  // Unmatched Moniepoint payments from the last 12 hours that could be this order's (within ₦50 of
  // `amount`, or of the outstanding balance when not given). Close & Pay offers these first.
  suggestUnreconciledTransfers: async (orderId: string, amount?: number): Promise<MoniepointUnreconciledTransfer[]> => {
    const response = await apiClient.get<ApiResponse<MoniepointUnreconciledTransfer[]>>(
      '/moniepoint-unreconciled-transfers/suggestions',
      { params: { orderId, ...(amount ? { amount } : {}) } },
    )
    return response.data.data
  },
  assignUnreconciledTransfer: async (id: string, orderId: string) => {
    const response = await apiClient.post<ApiResponse<MoniepointUnreconciledTransfer>>(
      `/moniepoint-unreconciled-transfers/${id}/assign`,
      { orderId },
    )
    return response.data.data
  },
  resolveUnreconciledTransferToWallet: async (id: string, customerId: string, notes?: string) => {
    const response = await apiClient.post<ApiResponse<MoniepointUnreconciledTransfer>>(
      `/moniepoint-unreconciled-transfers/${id}/resolve-wallet`,
      { customerId, notes },
    )
    return response.data.data
  },
  ignoreUnreconciledTransfer: async (id: string, notes?: string) => {
    const response = await apiClient.post<ApiResponse<MoniepointUnreconciledTransfer>>(
      `/moniepoint-unreconciled-transfers/${id}/ignore`,
      { notes },
    )
    return response.data.data
  },
}
