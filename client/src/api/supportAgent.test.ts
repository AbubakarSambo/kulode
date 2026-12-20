import { describe, it, expect, vi, beforeEach } from 'vitest'

const { post, get, patch } = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), patch: vi.fn() }))
vi.mock('axios', () => ({ default: { create: () => ({ post, get, patch }) } }))

import { supportAgentApi } from './supportAgent'

// The server wraps every response as { success, data } (transform interceptor).
const wrap = <T,>(data: T) => ({ data: { success: true, data } })

describe('supportAgentApi', () => {
  beforeEach(() => vi.resetAllMocks())

  it('unwraps the draft from the server envelope and sends the admin token', async () => {
    const draft = { turnId: 't', topic: 'x', reply: 'r', articles: [], accountCheck: '', handoff: false, handoffReason: '', confidence: 'high', toolsUsed: ['diagnose_item_printing'] }
    post.mockResolvedValue(wrap(draft))
    const result = await supportAgentApi.draft('admin-token', { organizationId: 'o', question: 'q', source: 'synthetic' })
    expect(result).toEqual(draft)
    expect(post).toHaveBeenCalledWith('/platform/support-agent/draft', { organizationId: 'o', question: 'q', source: 'synthetic' }, { headers: { Authorization: 'Bearer admin-token' } })
  })

  it('unwraps a turn from the server envelope', async () => {
    const turn = { id: 't', verdict: null, steps: [] }
    get.mockResolvedValue(wrap(turn))
    expect(await supportAgentApi.getTurn('admin-token', 't')).toEqual(turn)
  })
})
