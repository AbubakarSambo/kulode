import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/stores/auth'
import { SupportAgentChat } from './SupportAgentChat'

const { draft, getTurn, recordOutcome, sendHandover } = vi.hoisted(() => ({ draft: vi.fn(), getTurn: vi.fn(), recordOutcome: vi.fn(), sendHandover: vi.fn() }))
vi.mock('@/api/supportAgent', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/supportAgent')>()),
  supportAgentApi: { draft, getTurn, recordOutcome, sendHandover },
}))

const DRAFT = {
  turnId: 'turn-1',
  topic: 'Printing / routing',
  reply: 'Tick the Rice category under Manage routing.',
  articles: ['articles/printing.md'],
  accountCheck: '',
  handoff: false,
  handoffReason: '',
  confidence: 'high' as const,
  toolsUsed: ['diagnose_item_printing'],
}

const adminUser = { id: 'admin-1', isPlatformAdmin: true, roles: ['SUPER_ADMIN'], organizationId: 'org-admin', organizationName: 'Tarione' }
const viewing = { id: 'owner-1', roles: ['SUPER_ADMIN'], organizationId: 'org-1', organizationName: 'The Courtyard', impersonation: { expiresAt: new Date(Date.now() + 3_600_000).toISOString() } }

function setSession({ impersonating = true, admin = true } = {}) {
  useAuthStore.setState({
    user: (impersonating ? viewing : adminUser) as never,
    token: 'impersonation-token',
    impersonationOrigin: impersonating ? ({ user: { ...adminUser, isPlatformAdmin: admin }, token: 'admin-token' } as never) : null,
  })
}

function renderChat() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <SupportAgentChat />
    </QueryClientProvider>,
  )
}

async function ask(text = 'jollof is not printing') {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Open support agent' }))
  await user.type(screen.getByLabelText('Question'), text)
  await user.click(screen.getByRole('button', { name: /Ask/ }))
  await screen.findByText(DRAFT.reply)
  return user
}

describe('SupportAgentChat', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    draft.mockResolvedValue(DRAFT)
    recordOutcome.mockResolvedValue({ ok: true })
    getTurn.mockResolvedValue({ id: 'turn-1', verdict: null, steps: [{ seq: 1, kind: 'model', name: 'm', resultSummary: {}, error: null, durationMs: 5 }, { seq: 2, kind: 'tool', name: 'diagnose_item_printing', resultSummary: { findings: ['CATEGORY_NOT_ON_ANY_PRINTER'] }, error: null, durationMs: 9 }] })
    setSession()
  })

  it('is not there for a normal session', () => {
    setSession({ impersonating: false })
    renderChat()
    expect(screen.queryByRole('button', { name: 'Open support agent' })).not.toBeInTheDocument()
  })

  it('is not there during "View as" unless the parked session is a platform admin\'s', () => {
    setSession({ admin: false })
    renderChat()
    expect(screen.queryByRole('button', { name: 'Open support agent' })).not.toBeInTheDocument()
  })

  it('shows during "View as", named for the business being viewed', async () => {
    renderChat()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open support agent' }))
    expect(screen.getByText('Asking as The Courtyard')).toBeInTheDocument()
  })

  it('asks about the viewed business, with the admin\'s own token, as a synthetic question by default', async () => {
    renderChat()
    await ask()
    expect(draft).toHaveBeenCalledWith('admin-token', { organizationId: 'org-1', question: 'jollof is not printing', source: 'synthetic' })
  })

  it('marks a question as real when the box is ticked', async () => {
    renderChat()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open support agent' }))
    await user.click(screen.getByLabelText('From a real customer'))
    await user.type(screen.getByLabelText('Question'), 'q')
    await user.click(screen.getByRole('button', { name: /Ask/ }))
    await waitFor(() => expect(draft).toHaveBeenCalled())
    expect(draft.mock.calls[0][1].source).toBe('real')
  })

  it('shows the reply with its topic, the tool it used and the articles', async () => {
    renderChat()
    await ask()
    expect(screen.getByText('Printing / routing')).toBeInTheDocument()
    expect(screen.getByText('diagnose item printing')).toBeInTheDocument()
    expect(screen.getByText('Articles: articles/printing.md')).toBeInTheDocument()
  })

  it('records "right" with the admin\'s token', async () => {
    renderChat()
    const user = await ask()
    await user.click(screen.getByRole('button', { name: 'Right' }))
    await waitFor(() => expect(recordOutcome).toHaveBeenCalledWith('admin-token', 'turn-1', { verdict: 'right' }))
    expect(await screen.findByText('Marked right.')).toBeInTheDocument()
  })

  it('records an edit with the corrected reply', async () => {
    renderChat()
    const user = await ask()
    await user.click(screen.getByRole('button', { name: 'Edit it' }))
    const box = screen.getByLabelText('Your corrected reply')
    expect(box).toHaveValue(DRAFT.reply)
    await user.clear(box)
    await user.type(box, 'Go to Printers, then Manage routing.')
    await user.click(screen.getByRole('button', { name: 'Save correction' }))
    await waitFor(() => expect(recordOutcome).toHaveBeenCalledWith('admin-token', 'turn-1', { verdict: 'edited', finalAnswerSent: 'Go to Printers, then Manage routing.' }))
    expect(await screen.findByText('Marked edited and your version saved.')).toBeInTheDocument()
  })

  it('records wrong, with or without what it should have said', async () => {
    renderChat()
    const user = await ask()
    await user.click(screen.getByRole('button', { name: 'Wrong' }))
    await user.click(screen.getByRole('button', { name: 'Mark wrong' }))
    await waitFor(() => expect(recordOutcome).toHaveBeenCalledWith('admin-token', 'turn-1', { verdict: 'wrong', finalAnswerSent: undefined }))
  })

  it('cannot save an empty edit', async () => {
    renderChat()
    const user = await ask()
    await user.click(screen.getByRole('button', { name: 'Edit it' }))
    await user.clear(screen.getByLabelText('Your corrected reply'))
    expect(screen.getByRole('button', { name: 'Save correction' })).toBeDisabled()
  })

  it('shows what the agent checked, from the recorded trace', async () => {
    renderChat()
    const user = await ask()
    await user.click(screen.getByRole('button', { name: /What it checked/ }))
    expect(await screen.findByText('diagnose item printing: category not on any printer')).toBeInTheDocument()
    expect(getTurn).toHaveBeenCalledWith('admin-token', 'turn-1')
  })

  it('says so inline when the agent is switched off', async () => {
    draft.mockRejectedValue({ response: { status: 503, data: { message: 'The support agent is switched off' } } })
    renderChat()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open support agent' }))
    await user.type(screen.getByLabelText('Question'), 'q')
    await user.click(screen.getByRole('button', { name: /Ask/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The support agent is switched off.')
  })

  it('tells the admin when their own session has expired, instead of ending "View as"', async () => {
    draft.mockRejectedValue({ response: { status: 401, data: {} } })
    renderChat()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open support agent' }))
    await user.type(screen.getByLabelText('Question'), 'q')
    await user.click(screen.getByRole('button', { name: /Ask/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your own admin session has expired')
    expect(useAuthStore.getState().impersonationOrigin).not.toBeNull()
  })

  it('does not crash on a draft that is missing its list fields', async () => {
    draft.mockResolvedValue({ turnId: null, topic: 'x', reply: 'Plain reply', handoff: false, confidence: 'low' })
    renderChat()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open support agent' }))
    await user.type(screen.getByLabelText('Question'), 'q')
    await user.click(screen.getByRole('button', { name: /Ask/ }))
    expect(await screen.findByText('Plain reply')).toBeInTheDocument()
  })

  it('sends the team alert only for a draft that needs a person, once', async () => {
    draft.mockResolvedValue({ ...DRAFT, handoff: true, handoffReason: 'Money' })
    sendHandover.mockResolvedValue({ sent: true })
    renderChat()
    const user = await ask()
    expect(sendHandover).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Send the team alert' }))
    expect(sendHandover).toHaveBeenCalledWith('admin-token', 'turn-1')
    expect(await screen.findByText('Alert sent to the TariOne team on WhatsApp.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send the team alert' })).toBeDisabled()
  })

  it('says when alerts are switched off, and offers none for a normal answer', async () => {
    renderChat()
    const user = await ask()
    expect(screen.queryByRole('button', { name: 'Send the team alert' })).not.toBeInTheDocument()
    draft.mockResolvedValue({ ...DRAFT, reply: 'Passed on', handoff: true })
    sendHandover.mockResolvedValue({ sent: false, reason: 'off' })
    await user.type(screen.getByLabelText('Question'), 'my money')
    await user.click(screen.getByRole('button', { name: /Ask/ }))
    await user.click(await screen.findByRole('button', { name: 'Send the team alert' }))
    expect(await screen.findByText('Handover alerts are switched off.')).toBeInTheDocument()
  })

  it('continues the same chat until New chat is pressed', async () => {
    draft.mockResolvedValue({ ...DRAFT, conversationId: 'chat-1' })
    renderChat()
    const user = await ask()
    expect(draft.mock.calls[0][1]).not.toHaveProperty('conversationId')
    const again = async (n: number) => {
      await user.type(screen.getByLabelText('Question'), 'the jollof')
      await user.click(screen.getByRole('button', { name: /Ask/ }))
      await waitFor(() => expect(draft).toHaveBeenCalledTimes(n))
    }
    await again(2)
    expect(draft.mock.calls[1][1].conversationId).toBe('chat-1')
    await waitFor(() => expect(screen.getByRole('button', { name: 'New chat' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'New chat' }))
    expect(screen.queryByText(DRAFT.reply)).not.toBeInTheDocument()
    await again(3)
    expect(draft.mock.calls[2][1]).not.toHaveProperty('conversationId')
  })

  it('does not send an empty question', async () => {
    renderChat()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open support agent' }))
    expect(screen.getByRole('button', { name: /Ask/ })).toBeDisabled()
  })
})
