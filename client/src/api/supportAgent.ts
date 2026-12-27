import axios, { AxiosError } from 'axios'
import type { ApiResponse } from '@/types'

// Every API response is wrapped as { success, data } by the server's transform interceptor, so the
// payload is r.data.data (the same as every other module in this folder).
// The support agent's endpoints are platform-admin only. During a "View as" session the app's own
// token belongs to the restaurant's (read-only) Super Admin, so these calls carry the admin's parked
// token instead. They use their own client, not apiClient, so the app-wide handling of 401 (which
// ends the "View as" session and redirects) and of 5xx (generic toasts) never fires here: the chat
// shows errors itself.
const BASE_URL = import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api/v1` : '/api/v1'
const http = axios.create({ baseURL: BASE_URL, headers: { 'Content-Type': 'application/json' } })

export type SupportVerdict = 'right' | 'edited' | 'wrong'

export interface SupportDraft {
  turnId: string | null
  conversationId?: string | null
  topic: string
  reply: string
  articles: string[]
  accountCheck: string
  handoff: boolean
  handoffReason: string
  confidence: 'high' | 'medium' | 'low'
  toolsUsed: string[]
}

export interface SupportTurnStep {
  seq: number
  kind: 'tool' | 'kb' | 'model'
  name: string
  resultSummary: Record<string, unknown> | null
  error: string | null
  durationMs: number
}

export interface SupportTurn {
  id: string
  verdict: SupportVerdict | null
  steps: SupportTurnStep[]
}

export interface SupportHandoverResult {
  sent: boolean
  reason?: 'off' | 'no_number' | 'not_a_handoff' | 'already_sent' | 'failed'
}

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })

export const supportAgentApi = {
  draft: (
    token: string,
    body: { organizationId: string; question: string; conversationId?: string; source: 'real' | 'synthetic' },
  ): Promise<SupportDraft> =>
    http.post<ApiResponse<SupportDraft>>('/platform/support-agent/draft', body, auth(token)).then((r) => r.data.data),

  getTurn: (token: string, turnId: string): Promise<SupportTurn> =>
    http.get<ApiResponse<SupportTurn>>(`/platform/support-agent/turns/${turnId}`, auth(token)).then((r) => r.data.data),

  // Sends the TariOne team's own WhatsApp alert for a draft that needs a person. Never a customer.
  sendHandover: (token: string, turnId: string): Promise<SupportHandoverResult> =>
    http.post<ApiResponse<SupportHandoverResult>>(`/platform/support-agent/turns/${turnId}/handover`, {}, auth(token)).then((r) => r.data.data),

  recordOutcome: (token: string, turnId: string, body: { verdict: SupportVerdict; finalAnswerSent?: string }) =>
    http.patch(`/platform/support-agent/turns/${turnId}`, body, auth(token)).then((r) => r.data),
}

export function handoverMessage(result: SupportHandoverResult): string {
  if (result.sent) return 'Alert sent to the TariOne team on WhatsApp.'
  if (result.reason === 'off') return 'Handover alerts are switched off.'
  if (result.reason === 'no_number') return 'No WhatsApp number is set for handover alerts.'
  if (result.reason === 'already_sent') return 'This alert was already sent.'
  if (result.reason === 'not_a_handoff') return 'This draft does not need a person, so there is nothing to send.'
  return 'WhatsApp did not accept the alert. Try again.'
}

// One sentence the chat can show for a failed call.
export function supportAgentErrorMessage(error: unknown): string {
  const e = error as AxiosError<{ message?: string }>
  const status = e.response?.status
  const message = e.response?.data?.message
  if (status === 401) return 'Your own admin session has expired. Exit "View as" and sign in again.'
  if (status === 403) return 'Only platform admins can use the support agent.'
  if (status === 503) return message ? `${message}.` : 'The support agent is unavailable.'
  if (status === 404) return message ?? 'Not found.'
  if (status === 400) return Array.isArray(message) ? message.join(' ') : message ?? 'That question was not accepted.'
  return 'Something went wrong. Try again.'
}
