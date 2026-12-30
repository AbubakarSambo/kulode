import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { whatsappRepliesApi, type WhatsappReply } from '@/api/whatsappReplies'
import { WhatsappRepliesPanel } from './WhatsappRepliesPanel'

vi.mock('@/api/whatsappReplies', () => ({ whatsappRepliesApi: { list: vi.fn() } }))

const reply = (over: Partial<WhatsappReply> = {}): WhatsappReply => ({
  id: 'r1', body: 'Thank you!', messageType: 'text', intent: 'OTHER', receivedAt: '2026-12-28T11:30:00Z', phone: '2348000000000',
  topic: 'loyalty', sentAt: '2026-12-28T10:00:00Z', exact: true, organizationId: 'o1', business: 'Test Kitchen', isTestAccount: false, ...over,
})
const onOpen = vi.fn()
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhatsappRepliesPanel onOpenOrganization={onOpen} />
    </QueryClientProvider>,
  )

describe('WhatsappRepliesPanel', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(whatsappRepliesApi.list).mockResolvedValue({ replies: [reply()], hasMore: false })
  })

  it('shows the reply, who sent it and what they answered, in Lagos time', async () => {
    show()
    expect(await screen.findByText('Thank you!')).toBeInTheDocument()
    expect(screen.getByText('+2348000000000')).toBeInTheDocument()
    expect(screen.getByText(/28 Dec.*12:30/)).toBeInTheDocument()
    expect(screen.getByText(/Replied to: Loyalty, sent 28 Dec.*11:00/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Test Kitchen' }))
    expect(onOpen).toHaveBeenCalledWith('o1')
  })

  it('does not claim to know what they answered when WhatsApp did not say', async () => {
    vi.mocked(whatsappRepliesApi.list).mockResolvedValue({
      replies: [
        reply({ exact: false, topic: 'reports' }),
        reply({ id: 'r2', topic: 'none', sentAt: null, exact: false, organizationId: null, business: null }),
      ],
      hasMore: false,
    })
    show()
    expect(await screen.findByText(/Last message we sent them: Reports and summaries/)).toBeInTheDocument()
    expect(screen.getByText('We have no earlier message to this number.')).toBeInTheDocument()
    expect(screen.queryByText(/Replied to/)).not.toBeInTheDocument()
  })

  it('names a voice note and marks a request to stop', async () => {
    vi.mocked(whatsappRepliesApi.list).mockResolvedValue({
      replies: [reply({ body: '', messageType: 'audio' }), reply({ id: 'r2', body: 'STOP', intent: 'OPT_OUT' })],
      hasMore: false,
    })
    show()
    expect(await screen.findByText('Voice note (contents not saved)')).toBeInTheDocument()
    expect(screen.getByText('Asked to stop')).toBeInTheDocument()
  })

  it('pages, and searches from the first page', async () => {
    vi.mocked(whatsappRepliesApi.list).mockResolvedValue({ replies: [reply()], hasMore: true })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Older' }))
    await waitFor(() => expect(whatsappRepliesApi.list).toHaveBeenLastCalledWith({ topic: 'all', search: undefined, page: 2 }))
    await userEvent.type(screen.getByLabelText('Search by message, number or business'), 'thank{Enter}')
    await waitFor(() => expect(whatsappRepliesApi.list).toHaveBeenLastCalledWith({ topic: 'all', search: 'thank', page: 1 }))
  })

  it('says so when it could not load', async () => {
    vi.mocked(whatsappRepliesApi.list).mockRejectedValue(new Error('down'))
    show()
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load WhatsApp replies.")
  })
})
