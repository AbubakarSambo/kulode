import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { supportInboxApi, type SupportChatTurn } from '@/api/supportInbox'
import { SupportChatsPanel } from './SupportChatsPanel'

vi.mock('@/api/supportInbox', () => ({ supportInboxApi: { list: vi.fn(), review: vi.fn() } }))

const turn = (over: Partial<SupportChatTurn> = {}): SupportChatTurn => ({
  id: 't1', reference: 'abcd1234', createdAt: '2026-12-28T11:30:00Z', question: 'jollof not printing', answer: 'Tick the category.',
  withheld: false, handoff: false, handoffReason: null, alertedAt: null, helped: null, verdict: null, checks: ['Printing: agent offline'], ...over,
})
const page = (turns: SupportChatTurn[], hasMore = false) => ({
  chats: [{ conversationId: 'c1', organizationId: 'o1', business: 'Test Kitchen', askedBy: { name: 'Ada Test', phone: null, roles: ['CASHIER', 'SUPER_ADMIN'] }, turns }],
  hasMore,
})
const onOpen = vi.fn()
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SupportChatsPanel onOpenOrganization={onOpen} />
    </QueryClientProvider>,
  )

describe('SupportChatsPanel', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(supportInboxApi.list).mockResolvedValue(page([turn()]))
    vi.mocked(supportInboxApi.review).mockResolvedValue({})
  })

  it('shows who asked, what they were told and what was checked, in Lagos time', async () => {
    show()
    expect(await screen.findByText('jollof not printing')).toBeInTheDocument()
    expect(screen.getByText('Tick the category.')).toBeInTheDocument()
    expect(screen.getByText('Ada Test, Cashier and Super Admin')).toBeInTheDocument()
    expect(screen.getByText(/28 Dec.*12:30/)).toBeInTheDocument()
    expect(screen.getByText('Checked: Printing: agent offline')).toBeInTheDocument()
    expect(screen.queryByText(/alerted/i)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Test Kitchen' }))
    expect(onOpen).toHaveBeenCalledWith('o1')
  })

  it('says plainly when nobody was alerted and when the customer never saw the reply', async () => {
    vi.mocked(supportInboxApi.list).mockResolvedValue(page([turn({ handoff: true, handoffReason: 'Money', withheld: true, helped: false })]))
    show()
    expect(await screen.findByText('Nobody was alerted')).toBeInTheDocument()
    expect(screen.getByText(/did not see this reply/)).toBeInTheDocument()
    expect(screen.getByText('Did not help', { selector: 'span.rounded-full' })).toBeInTheDocument()
  })

  it('records a review', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Wrong' }))
    await waitFor(() => expect(supportInboxApi.review).toHaveBeenCalledWith('t1', 'wrong'))
    await waitFor(() => expect(supportInboxApi.list).toHaveBeenCalledTimes(2))
  })

  it('searches from the first page', async () => {
    vi.mocked(supportInboxApi.list).mockResolvedValue(page([turn()], true))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Older' }))
    await waitFor(() => expect(supportInboxApi.list).toHaveBeenLastCalledWith({ filter: 'all', search: undefined, page: 2 }))
    await userEvent.type(screen.getByLabelText('Search by business or alert reference'), 'abcd1234{Enter}')
    await waitFor(() => expect(supportInboxApi.list).toHaveBeenLastCalledWith({ filter: 'all', search: 'abcd1234', page: 1 }))
  })

  it('tells an empty list from a failed one', async () => {
    vi.mocked(supportInboxApi.list).mockResolvedValue({ chats: [], hasMore: false })
    const { unmount } = show()
    expect(await screen.findByText(/No chats yet/)).toBeInTheDocument()
    unmount()
    vi.mocked(supportInboxApi.list).mockRejectedValue(new Error('x'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load support chats")
  })
})
