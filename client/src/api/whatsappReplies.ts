import apiClient from './client'
import type { ApiResponse } from '@/types'

export type ReplyTopic = 'loyalty' | 'year_in_review' | 'reports' | 'invoices' | 'online_orders' | 'support' | 'other' | 'none'
export type ReplyTopicFilter = 'all' | Exclude<ReplyTopic, 'other'>

export interface WhatsappReply {
  id: string
  body: string
  messageType: string
  intent: string | null
  receivedAt: string
  phone: string
  /** What the message they answered was about; 'none' when we never messaged that number. */
  topic: ReplyTopic
  sentAt: string | null
  /** True when WhatsApp told us which message they replied to; false when it is the last one we sent them. */
  exact: boolean
  organizationId: string | null
  business: string | null
  isTestAccount: boolean
}

export interface WhatsappReplyPage {
  replies: WhatsappReply[]
  hasMore: boolean
}

// Platform admin only: every message people sent to the WhatsApp number.
export const whatsappRepliesApi = {
  list: ({ topic, search, page }: { topic: ReplyTopicFilter; search?: string; page: number }): Promise<WhatsappReplyPage> =>
    apiClient
      .get<ApiResponse<WhatsappReplyPage>>('/platform/whatsapp/replies', { params: { topic: topic === 'all' ? undefined : topic, search, page } })
      .then((r) => r.data.data),
}
