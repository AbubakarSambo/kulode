import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { wrappedApi, type WrappedFunnel, type WrappedLink, type WrappedSendPreview, type WrappedSettings } from '@/api'
import { WrappedSettingsPage } from './WrappedSettingsPage'

vi.mock('@/api', () => ({
  customersApi: { bulkConsentPreview: vi.fn().mockResolvedValue({ regulars: 0, all: 0, optedOut: 0, batches: [] }), bulkRecordConsent: vi.fn(), undoBulkConsent: vi.fn() },
  wrappedApi: {
    getSettings: vi.fn(),
    setEnabled: vi.fn(),
    generate: vi.fn(),
    getLinks: vi.fn(),
    setRevoked: vi.fn(),
    getSendPreview: vi.fn(),
    sendAll: vi.fn(),
    sendOne: vi.fn(),
    sendTest: vi.fn(),
    getAnalytics: vi.fn(),
  },
}))
vi.mock('@/components/layout', () => ({ Header: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const settings = (o: Partial<WrappedSettings> = {}): WrappedSettings => ({ enabled: false, available: true, year: 2026, links: 0, lastGeneratedAt: null, ...o })
const link = (o: Partial<WrappedLink> = {}): WrappedLink => ({
  customerId: 'c1', name: 'Ada Obi', phone: '0803', visits: 12, token: 't1', revoked: false,
  hasConsent: true, sendStatus: null, sentAt: null, sendError: null, openedAt: null, finished: false, shared: false, ...o,
})
const preview = (o: Partial<WrappedSendPreview> = {}): WrappedSendPreview => ({
  year: 2026, sendingEnabled: true, testAccount: false, ready: 0, queued: 0, alreadySent: 0, noPhone: 0, noConsent: 0, revoked: 0, ...o,
})

const funnel = (o: Partial<WrappedFunnel> = {}): WrappedFunnel => ({
  links: 10, sent: 8, opened: 4, openedOfSent: 4, finished: 2, shared: 1, replayed: 0, brandClicked: 1, brandClicks: 1, cardShares: [], leftAt: [], ...o,
})

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WrappedSettingsPage />
    </QueryClientProvider>,
  )
}

function withLinks(links: WrappedLink[], p: Partial<WrappedSendPreview> = {}) {
  vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings({ enabled: true, links: links.length }))
  vi.mocked(wrappedApi.getLinks).mockResolvedValue(links)
  vi.mocked(wrappedApi.getSendPreview).mockResolvedValue(preview(p))
}

describe('WrappedSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings())
    vi.mocked(wrappedApi.getLinks).mockResolvedValue([])
    vi.mocked(wrappedApi.getSendPreview).mockResolvedValue(preview())
    vi.mocked(wrappedApi.getAnalytics).mockResolvedValue({ year: 2026, ...funnel() })
  })

  it('starts off, with no build button until the owner opts in', async () => {
    renderPage()
    expect(await screen.findByLabelText(/Let my regulars see their year/)).not.toBeChecked()
    expect(screen.queryByText(/Build 2026 reviews/)).not.toBeInTheDocument()
    expect(screen.queryByText('Send on WhatsApp')).not.toBeInTheDocument()
  })

  it('says plainly that no spend is shown', async () => {
    renderPage()
    expect(await screen.findByText(/never shows what anyone spent/)).toBeInTheDocument()
  })

  it('tells the owner which items are left out', async () => {
    renderPage()
    expect(await screen.findByText(/items priced under ₦1,500 \(takeout packs, cups, water, small add-ons\) are left out/)).toBeInTheDocument()
  })

  it('switches on', async () => {
    vi.mocked(wrappedApi.setEnabled).mockResolvedValue(settings({ enabled: true }))
    renderPage()
    await userEvent.click(await screen.findByLabelText(/Let my regulars see their year/))
    expect(wrappedApi.setEnabled).toHaveBeenCalledWith(true)
  })

  it('builds the reviews and lists each diner with a link', async () => {
    withLinks([link(), link({ customerId: 'c2', name: 'Ben Eze', phone: null, visits: 5, token: 't2', revoked: true })])
    vi.mocked(wrappedApi.generate).mockResolvedValue({ year: 2026, generated: 2, customersWithOrders: 3 })
    renderPage()
    expect(await screen.findByText('Ada Obi')).toBeInTheDocument()
    expect(screen.getByText(/12 visits · 0803/)).toBeInTheDocument()
    expect(screen.getByText(/link off/)).toBeInTheDocument()
    expect(screen.getAllByText('Copy link')).toHaveLength(1)
    await userEvent.click(screen.getByText('Refresh 2026 reviews'))
    expect(wrappedApi.generate).toHaveBeenCalled()
  })

  it('turns one diner off', async () => {
    withLinks([link({ visits: 3 })])
    vi.mocked(wrappedApi.setRevoked).mockResolvedValue({ customerId: 'c1', revoked: true })
    renderPage()
    await userEvent.click(await screen.findByText('Turn off'))
    expect(wrappedApi.setRevoked).toHaveBeenCalledWith('c1', true)
  })

  it('explains itself for a shop', async () => {
    vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings({ available: false }))
    renderPage()
    expect(await screen.findByText(/is for restaurants/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Let my regulars/)).not.toBeInTheDocument()
  })

  describe('how it is going', () => {
    it('shows what happened after the links went out', async () => {
      withLinks([link()])
      vi.mocked(wrappedApi.getAnalytics).mockResolvedValue({ year: 2026, ...funnel({ leftAt: [{ card: 3, diners: 2 }, { card: 6, diners: 1 }] }) })
      renderPage()
      expect(await screen.findByText("How it's going")).toBeInTheDocument()
      expect(screen.getByText('50% of those sent')).toBeInTheDocument() // 4 opened of 8 sent
      expect(screen.getByText('50% of those who opened')).toBeInTheDocument() // 2 finished of 4 opened
      expect(screen.getByText(/card 3 \(2 people\), card 6 \(1 person\)/)).toBeInTheDocument()
    })

    it('says which cards were shared as a picture', async () => {
      withLinks([link()])
      vi.mocked(wrappedApi.getAnalytics).mockResolvedValue({ year: 2026, ...funnel({ cardShares: [{ card: 'meal', shares: 3 }, { card: 'top', shares: 1 }] }) })
      renderPage()
      expect(await screen.findByText(/signature dish \(3\), top items \(1\)/)).toBeInTheDocument()
    })

    it('falls back to all links before anything is sent', async () => {
      withLinks([link()])
      vi.mocked(wrappedApi.getAnalytics).mockResolvedValue({ year: 2026, ...funnel({ sent: 0, opened: 3, links: 6, finished: 0 }) })
      renderPage()
      expect(await screen.findByText('50% of all links')).toBeInTheDocument()
    })

    it('is hidden until there are links', async () => {
      vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings({ enabled: true, links: 0 }))
      renderPage()
      await screen.findByLabelText(/Let my regulars see their year/)
      expect(screen.queryByText("How it's going")).not.toBeInTheDocument()
    })

    it('marks each diner who opened, finished or shared', async () => {
      withLinks([link({ openedAt: '2026-12-02T10:00:00Z', finished: true, shared: true }), link({ customerId: 'c2', name: 'Ben Eze', token: 't2' })])
      renderPage()
      expect(await screen.findByText(/opened, finished, shared/)).toBeInTheDocument()
    })
  })

  describe('sending on WhatsApp', () => {
    it('names how many will get one and why the rest will not', async () => {
      withLinks([link()], { ready: 3, alreadySent: 2, noPhone: 4, noConsent: 5, revoked: 1 })
      renderPage()
      expect(await screen.findByText('Send to 3 people')).toBeInTheDocument()
      expect(screen.getByText(/2 already sent · 4 with no phone number · 5 who haven't agreed to messages · 1 turned off/)).toBeInTheDocument()
    })

    it('asks first, then queues, and says it goes out over a few minutes', async () => {
      withLinks([link()], { ready: 3 })
      vi.mocked(wrappedApi.sendAll).mockResolvedValue({ year: 2026, queued: 3 })
      renderPage()
      await userEvent.click(await screen.findByText('Send to 3 people'))
      expect(wrappedApi.sendAll).not.toHaveBeenCalled() // nothing goes until they confirm
      expect(screen.getByText(/pressing this again never sends twice/)).toBeInTheDocument()
      const dialog = screen.getByText(/pressing this again never sends twice/).closest('.relative') as HTMLElement
      await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }))
      expect(wrappedApi.sendAll).toHaveBeenCalledTimes(1)
    })

    it('cancelling sends nothing', async () => {
      withLinks([link()], { ready: 3 })
      renderPage()
      await userEvent.click(await screen.findByText('Send to 3 people'))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(wrappedApi.sendAll).not.toHaveBeenCalled()
    })

    it('has no button when no one is ready', async () => {
      withLinks([link()], { ready: 0, alreadySent: 2 })
      renderPage()
      expect(await screen.findByText('No one to send to')).toBeDisabled()
    })

    it('says so when sending is not switched on, and offers no send button', async () => {
      withLinks([link()], { sendingEnabled: false, ready: 3 })
      renderPage()
      expect(await screen.findAllByText(/WhatsApp sending isn't switched on yet/)).not.toHaveLength(0)
      expect(screen.queryByText('Send to 3 people')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    })

    it('tells a demo business it never messages customers', async () => {
      withLinks([link()], { testAccount: true, ready: 3 })
      renderPage()
      expect(await screen.findByText(/demo business, so it never messages customers/)).toBeInTheDocument()
      expect(screen.queryByText('Send to 3 people')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    })

    it('sends one diner their link, and offers to send again once sent', async () => {
      withLinks([link(), link({ customerId: 'c2', name: 'Ben Eze', token: 't2', sendStatus: 'SENT', sentAt: '2026-12-02T10:00:00Z' })], { ready: 1 })
      vi.mocked(wrappedApi.sendOne).mockResolvedValue({ customerId: 'c1', status: 'SENT' })
      renderPage()
      expect(await screen.findByText(/Sent 2 Dec/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Send' }))
      expect(wrappedApi.sendOne).toHaveBeenCalledWith('c1')
      expect(screen.getByRole('button', { name: 'Send again' })).toBeInTheDocument()
    })

    it('shows why a diner cannot be messaged, with no send button for them', async () => {
      withLinks([
        link({ customerId: 'a', name: 'No Phone', phone: null }),
        link({ customerId: 'b', name: 'No Consent', hasConsent: false }),
      ])
      renderPage()
      expect(await screen.findByText(/No phone number/)).toBeInTheDocument()
      expect(screen.getByText(/Hasn't agreed to messages/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    })

    it('shows a failed send with its reason, and lets it be retried', async () => {
      withLinks([link({ sendStatus: 'FAILED', sendError: 'template not approved' })])
      renderPage()
      expect(await screen.findByText(/Failed: template not approved/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
    })

    it('shows a queued diner as queued, with no button to send them twice', async () => {
      withLinks([link({ sendStatus: 'PENDING' })])
      renderPage()
      expect(await screen.findByText(/Queued to send/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()
    })
  })

  describe('try it on yourself', () => {
    const open = async () => {
      withLinks([link(), link({ customerId: 'c2', name: 'Ben Eze', token: 't2' })])
      vi.mocked(wrappedApi.sendTest).mockResolvedValue({ customerId: 'c2', sentTo: 'you' })
      renderPage()
      await screen.findByText('Try it on yourself')
    }

    it('sends the chosen diner\'s link to the number typed', async () => {
      await open()
      await userEvent.selectOptions(screen.getByLabelText("Use this diner's link"), 'c2')
      await userEvent.type(screen.getByLabelText('Send it to this number'), '0803 129 8465')
      await userEvent.click(screen.getByRole('button', { name: 'Send a test to me' }))
      expect(wrappedApi.sendTest).toHaveBeenCalledWith('c2', '0803 129 8465')
    })

    it('uses the first diner unless another is picked', async () => {
      await open()
      await userEvent.type(screen.getByLabelText('Send it to this number'), '0803 129 8465')
      await userEvent.click(screen.getByRole('button', { name: 'Send a test to me' }))
      expect(wrappedApi.sendTest).toHaveBeenCalledWith('c1', '0803 129 8465')
    })

    it('needs a number first', async () => {
      await open()
      expect(screen.getByRole('button', { name: 'Send a test to me' })).toBeDisabled()
    })

    it('works for a demo business, which cannot message customers', async () => {
      withLinks([link()], { testAccount: true })
      renderPage()
      await userEvent.type(await screen.findByLabelText('Send it to this number'), '0803 129 8465')
      expect(screen.getByRole('button', { name: 'Send a test to me' })).toBeEnabled()
    })

    it('is disabled, with the reason, until sending is switched on', async () => {
      withLinks([link()], { sendingEnabled: false })
      renderPage()
      await userEvent.type(await screen.findByLabelText('Send it to this number'), '0803 129 8465')
      const card = screen.getByText('Try it on yourself').closest('div')!.parentElement!.parentElement!
      expect(within(card).getByRole('button', { name: 'Send a test to me' })).toBeDisabled()
    })
  })
})
