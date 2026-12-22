import { apiClient } from './client'
import type { ApiResponse } from '@/types'

export type Coverage = 'NOT_UPLOADED' | 'PARTIAL' | 'COMPLETE'

export interface DaySummary {
  date: string
  coverage: Coverage
  recorded: number
  received: number
  difference: number
  needsAttention: number
  notOnStatement: number
  hasGap: boolean
}

export interface RecordedMoney {
  id: string
  kind: 'payment' | 'topup'
  amount: number
  at: string
  method: string
  label: string
}

interface Totals {
  count: number
  amount: number
  matched: number
}

interface Outgoing {
  id: string
  at: string
  amount: number
  to: string | null
  narration: string | null
}

export interface DayDetail extends DaySummary {
  start: string
  end: string
  byType: { card: Totals; transfer: Totals }
  terminals: (Totals & { terminalId: string | null; name: string | null; charges: number })[]
  account: {
    opening: number
    moneyIn: number
    charges: number
    moneyOut: number
    previousSweep: Outgoing | null
    closing: number
    outgoing: Outgoing[]
    sweep: (Outgoing & { leftInAccount: number }) | null
  }
  toSortOut: {
    id: string
    at: string
    amount: number
    card: boolean
    terminalId: string | null
    from: string | null
    inQueue: boolean
    candidates: RecordedMoney[]
  }[]
  missingSales: RecordedMoney[]
  lines: {
    id: string
    at: string
    amount: number
    charge: number
    card: boolean
    terminalId: string | null
    rrn: string | null
    status: 'matched' | 'explained' | 'choose' | 'unmatched'
    matchedTo: string | null
    canUndo: boolean
  }[]
}

export interface StatementUpload {
  id: string
  fileName: string
  accountNumber: string
  fromAt: string
  toAt: string
  lineCount: number
  newLineCount: number
  createdAt: string
}

export const reconciliationApi = {
  days: async (): Promise<DaySummary[]> =>
    (await apiClient.get<ApiResponse<DaySummary[]>>('/reconciliation/days')).data.data,
  day: async (date: string): Promise<DayDetail> =>
    (await apiClient.get<ApiResponse<DayDetail>>(`/reconciliation/days/${date}`)).data.data,
  uploads: async (): Promise<StatementUpload[]> =>
    (await apiClient.get<ApiResponse<StatementUpload[]>>('/reconciliation/statements')).data.data,
  upload: async (file: File): Promise<StatementUpload> => {
    const form = new FormData()
    form.append('file', file)
    const response = await apiClient.post<ApiResponse<StatementUpload>>('/reconciliation/statements', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return response.data.data
  },
  removeUpload: (id: string) => apiClient.delete(`/reconciliation/statements/${id}`),
  updateLine: (id: string, body: { paymentId?: string | null; note?: string | null }) =>
    apiClient.patch(`/reconciliation/lines/${id}`, body),
  sendToQueue: (id: string) => apiClient.post(`/reconciliation/lines/${id}/send-to-queue`),
  nameTerminal: (terminalId: string, name: string) =>
    apiClient.put(`/reconciliation/terminals/${encodeURIComponent(terminalId)}`, { name }),
}
