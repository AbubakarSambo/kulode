import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/stores/auth'
import { SupportChat } from './SupportChat'

const { status, ask, feedback } = vi.hoisted(() => ({ status: vi.fn(), ask: vi.fn(), feedback: vi.fn() }))
const { capture } = vi.hoisted(() => ({ capture: vi.fn() }))
vi.mock('@/lib/posthog', () => ({ posthog: { capture } }))
vi.mock('@/api/supportChat', () => ({ supportChatApi: { status, ask, feedback } }))

const ANSWER = { turnId: 't1', conversationId: 'c1', reply: 'Tick the Rice category.', handover: 'none' as const }

function show({ roles = ['ADMIN'], path = '/settings', impersonation }: { roles?: string[]; path?: string; impersonation?: object } = {}) {
  useAuthStore.setState({ user: { id: 'u1', organizationId: 'org-1', roles, impersonation } as never, token: 't' })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <SupportChat />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const send = async (text: string) => {
  const user = userEvent.setup()
  const opener = screen.queryByRole('button', { name: 'Open support chat' }) ?? (screen.queryByLabelText('Your question') ? null : await screen.findByRole('button', { name: 'Open support chat' }))
  if (opener) await user.click(opener)
  await user.type(screen.getByLabelText('Your question'), text)
  await user.click(screen.getByRole('button', { name: 'Send' }))
  return user
}

describe('SupportChat', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    status.mockResolvedValue({ available: true })
    ask.mockResolvedValue(ANSWER)
    feedback.mockResolvedValue({ handover: 'passed_on' })
  })

  it.each([['MANAGER'], ['CASHIER'], ['WAITER'], ['KITCHEN'], ['STOREKEEPER'], ['STAFF']])('is there for a %s', async (role) => {
    show({ roles: [role] })
    expect(await screen.findByRole('button', { name: 'Open support chat' })).toBeInTheDocument()
  })

  it('counts an opening, not just being on the page', async () => {
    show({ path: '/pos/orders' })
    const button = await screen.findByRole('button', { name: 'Open support chat' })
    expect(capture).not.toHaveBeenCalled()
    await userEvent.click(button)
    expect(capture).toHaveBeenCalledExactlyOnceWith('support_chat_opened', { page: '/pos/orders' })
  })

  it('starts empty for the next person on a shared till', async () => {
    show({ roles: ['CASHIER'] })
    await send('my private question')
    expect(await screen.findByText(ANSWER.reply)).toBeInTheDocument()
    act(() => useAuthStore.setState({ user: { id: 'u2', organizationId: 'org-1', roles: ['WAITER'] } as never }))
    expect(screen.queryByText('my private question')).not.toBeInTheDocument()
    expect(screen.queryByText(ANSWER.reply)).not.toBeInTheDocument()
  })

  it('is not there during "View as"', () => {
    show({ impersonation: { expiresAt: '2099-01-01' } })
    expect(status).not.toHaveBeenCalled()
  })

  it('is not there when Tarione has not switched it on', async () => {
    status.mockResolvedValue({ available: false })
    show()
    await waitFor(() => expect(status).toHaveBeenCalled())
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([['/pos/order/new'], ['/pos/orders/abc']])('keeps its button off the selling screen %s', async (path) => {
    show({ path })
    await waitFor(() => expect(status).toHaveBeenCalled())
    await Promise.resolve()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('answers, and carries the chat on with the next question', async () => {
    show()
    await send('jollof is not printing')
    expect(await screen.findByText(ANSWER.reply)).toBeInTheDocument()
    expect(ask.mock.calls[0][0]).toEqual({ question: 'jollof is not printing' })
    await send('i did that')
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
    expect(ask.mock.calls[1][0]).toEqual({ question: 'i did that', conversationId: 'c1' })
  })

  it('passes it on when the answer did not help', async () => {
    show()
    const user = await send('q')
    await user.click(await screen.findByRole('button', { name: 'No, ask the team' }))
    expect(feedback).toHaveBeenCalledWith('t1', false)
    expect(await screen.findByText(/Passed to the Tarione team/)).toBeInTheDocument()
  })

  it('still shows that it was passed on after closing and reopening', async () => {
    show()
    const user = await send('q')
    await user.click(await screen.findByRole('button', { name: 'No, ask the team' }))
    await screen.findByText(/Passed to the Tarione team/)
    await user.click(screen.getByRole('button', { name: 'Close support chat' }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open support chat' }))
    expect(screen.getByText(/Passed to the Tarione team/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No, ask the team' })).not.toBeInTheDocument()
  })

  it('never says it was passed on when the team could not be told', async () => {
    ask.mockResolvedValue({ ...ANSWER, handover: 'not_passed_on' })
    show()
    await send('my money')
    expect(await screen.findByText(/email support@tarione.com/)).toBeInTheDocument()
    expect(screen.queryByText(/Passed to the Tarione team/)).not.toBeInTheDocument()
  })

  it('shows the daily limit message, and a plain one for anything else', async () => {
    ask.mockRejectedValueOnce({ response: { status: 429, data: { message: 'You have reached the number of support questions for today. Please email support@tarione.com.' } } })
    show()
    await send('q')
    expect(await screen.findByRole('alert')).toHaveTextContent('questions for today')
    ask.mockRejectedValueOnce({ response: { status: 500, data: { message: 'prisma exploded' } } })
    await send('q2')
    expect(await screen.findByText(/That didn't go through/)).toBeInTheDocument()
    expect(screen.queryByText(/prisma/)).not.toBeInTheDocument()
  })

  it('says to check the connection when the question never arrived, and records it', async () => {
    ask.mockRejectedValue(new Error('Network Error'))
    show()
    await send('am stuck')
    expect(await screen.findByRole('alert')).toHaveTextContent("Check this device's Wi-Fi or internet")
    expect(capture).toHaveBeenCalledWith('support_chat_failed', { status: null, reached_server: false })
  })
})
