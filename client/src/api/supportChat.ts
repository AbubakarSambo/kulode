import apiClient from './client'
import type { ApiResponse } from '@/types'

export type SupportHandover = 'none' | 'pending' | 'passed_on' | 'not_passed_on'

export interface SupportChatReply {
  turnId: string | null
  conversationId: string | null
  reply: string
  handover: SupportHandover
}

export const supportChatApi = {
  status: (): Promise<{ available: boolean }> =>
    apiClient.get<ApiResponse<{ available: boolean }>>('/support-chat/status').then((r) => r.data.data),

  ask: (body: { question: string; conversationId?: string }): Promise<SupportChatReply> =>
    apiClient.post<ApiResponse<SupportChatReply>>('/support-chat/messages', body).then((r) => r.data.data),

  feedback: (turnId: string, helped: boolean): Promise<{ handover: SupportHandover }> =>
    apiClient
      .post<ApiResponse<{ handover: SupportHandover }>>(`/support-chat/messages/${turnId}/feedback`, { helped })
      .then((r) => r.data.data),
}
