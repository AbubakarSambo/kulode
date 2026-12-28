import apiClient from './client'
import type { ApiResponse } from '@/types'

export type SupportChatFilter = 'all' | 'needs_person' | 'not_helped' | 'not_reviewed'

export interface SupportChatTurn {
  id: string
  reference: string
  createdAt: string
  question: string
  answer: string | null
  /** The reply was held back, so the customer never saw it. */
  withheld: boolean
  handoff: boolean
  handoffReason: string | null
  alertedAt: string | null
  helped: boolean | null
  verdict: 'right' | 'edited' | 'wrong' | null
  checks: string[]
}

export interface SupportChatThread {
  conversationId: string
  organizationId: string | null
  business: string
  askedBy: { name: string; phone: string | null; roles?: string[] } | null
  turns: SupportChatTurn[]
}

export interface SupportChatPage {
  chats: SupportChatThread[]
  hasMore: boolean
}

// Platform admin only: what businesses asked in the in-app support chat.
export const supportInboxApi = {
  list: (params: { filter: SupportChatFilter; search?: string; page: number }): Promise<SupportChatPage> =>
    apiClient.get<ApiResponse<SupportChatPage>>('/platform/support-agent/chats', { params }).then((r) => r.data.data),

  review: (turnId: string, verdict: 'right' | 'wrong') =>
    apiClient.patch(`/platform/support-agent/turns/${turnId}`, { verdict }).then((r) => r.data),
}
