import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { platformWrappedApi, type WrappedFunnel, type WrappedPlatformSummary } from '@/api'
import { WrappedAnalyticsPanel } from './WrappedAnalyticsPanel'

vi.mock('@/api', () => ({ platformWrappedApi: { getSummary: vi.fn(), getReplies: vi.fn() } }))

const funnel = (o: Partial<WrappedFunnel> = {}): WrappedFunnel => ({
  links: 0, sent: 0, opened: 0, openedOfSent: 0, finished: 0, shared: 0, replayed: 0, brandClicked: 0, brandClicks: 0, cardShares: [], leftAt: [], ...o,
})

const summary = (o: Partial<WrappedPlatformSummary> = {}): WrappedPlatformSummary => ({
  year: 2026,
  restaurantsEnabled: 2,
  totals: funnel({ links: 30, sent: 20, opened: 10, finished: 5, shared: 2, brandClicked: 1, brandClicks: 3 }),
  restaurants: [
    { organizationId: 'o1', name: 'Living Room', isTestAccount: false, ...funnel({ links: 25, sent: 20, opened: 10, finished: 5, shared: 2, brandClicked: 1 }) },
    { organizationId: 'o2', name: 'The Courtyard', isTestAccount: true, ...funnel({ links: 5 }) },
  ],
  ...o,
})

function renderPanel() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WrappedAnalyticsPanel />
    </QueryClientProvider>,
  )
}

describe('WrappedAnalyticsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(platformWrappedApi.getSummary).mockResolvedValue(summary())
    vi.mocked(platformWrappedApi.getReplies).mockResolvedValue([])
  })

  it('lists what diners replied', async () => {
    vi.mocked(platformWrappedApi.getReplies).mockResolvedValue([
      { id: 'r1', body: 'Thanks, loved it', intent: 'OTHER', messageType: 'text', receivedAt: '2026-12-15T07:00:00Z', phone: '2348000000000', restaurant: 'Living Room' },
    ])
    renderPanel()
    expect(await screen.findByText('Thanks, loved it')).toBeInTheDocument()
  })

  it('shows the totals across restaurants', async () => {
    renderPanel()
    expect(await screen.findByText('Year in review 2026')).toBeInTheDocument()
    expect(screen.getByText(/2 restaurants have it switched on/)).toBeInTheDocument()
    expect(screen.getByText('50% of sent')).toBeInTheDocument() // 10 opened of 20 sent
    expect(screen.getByText('50% of opened')).toBeInTheDocument() // 5 finished of 10
    expect(screen.getByText('3 taps in all')).toBeInTheDocument()
  })

  it('lists each restaurant, marking demo ones', async () => {
    renderPanel()
    const living = (await screen.findByText('Living Room')).closest('tr')!
    expect(within(living).getByText('50%')).toBeInTheDocument()
    const demo = screen.getByText('The Courtyard').closest('tr')!
    expect(within(demo).getByText('Demo')).toBeInTheDocument()
  })

  it('says so when nobody has built any reviews', async () => {
    vi.mocked(platformWrappedApi.getSummary).mockResolvedValue(summary({ restaurants: [], restaurantsEnabled: 0, totals: funnel() }))
    renderPanel()
    expect(await screen.findByText(/No restaurant has built any reviews yet/)).toBeInTheDocument()
  })
})
