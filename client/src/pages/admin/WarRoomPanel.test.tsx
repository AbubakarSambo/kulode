import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { platformApi } from '@/api/platform'
import type { PlatformWarRoom } from '@/types'
import { WarRoomPanel } from './WarRoomPanel'

vi.mock('@/api/platform', () => ({ platformApi: { getWarRoom: vi.fn() } }))

const data: PlatformWarRoom = {
  generatedAt: '2026-12-12T12:00:00Z',
  dataStart: '2026-09-01T04:00:00Z',
  summary: {
    ordersToday: 50,
    ordersSameTimeLastWeek: 40,
    salesToday: 1000,
    salesSameTimeLastWeek: 0,
    venuesTradingNow: 4,
    venuesOrderedToday: 5,
    venuesActiveWeek: 6,
    mrr: 289000,
    payingCount: 4,
    usingWithoutPayingCount: 3,
  },
  attention: [
    { organizationId: 'o2', name: 'Quiet Cafe', kind: 'PAYING_QUIET', severity: 'critical', reason: 'Paying, but nothing recorded in 7 days' },
  ],
  venues: [
    {
      id: 'o1',
      name: 'Busy Bar',
      planTier: 'PRO',
      subscriptionStatus: 'ACTIVE',
      isGrandfathered: false,
      isPaying: true,
      monthlyRevenue: 49000,
      planEndsAt: '2027-01-01T00:00:00Z',
      today: { orders: 12, sales: 5000 },
      sameTimeLastWeek: { orders: 10, sales: 4000 },
      week: { orders: 90, sales: 40000 },
      changeFromUsual: -20,
      sparkline: [1, 2, 3],
      firstOrderAt: '2026-09-15T10:00:00Z',
      lastOrderAt: '2026-12-12T11:30:00Z',
      printAgent: 'OFFLINE',
      failedPrintsWeek: 7,
    },
  ],
}

const onOpen = vi.fn()
const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WarRoomPanel onOpenOrganization={onOpen} />
    </QueryClientProvider>,
  )

describe('WarRoomPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(platformApi.getWarRoom).mockResolvedValue(data)
  })

  it('shows today against last week, the problems and each venue', async () => {
    renderPanel()

    expect(await screen.findByText('Quiet Cafe')).toBeInTheDocument()
    expect(screen.getByText('+25%')).toBeInTheDocument()
    expect(screen.getByText('Nothing by this time last week')).toBeInTheDocument()
    expect(screen.getByText('-20%')).toBeInTheDocument()
    expect(screen.getByText('· 7 failed in 7 days')).toBeInTheDocument()
  })

  it('opens the organization from either list', async () => {
    renderPanel()

    fireEvent.click(await screen.findByText('Quiet Cafe'))
    fireEvent.click(screen.getByText('Busy Bar'))

    expect(onOpen.mock.calls).toEqual([['o2'], ['o1']])
  })

  it('says so when it cannot load', async () => {
    vi.mocked(platformApi.getWarRoom).mockRejectedValue(new Error('nope'))
    renderPanel()

    expect(await screen.findByText("Couldn't load the war room.")).toBeInTheDocument()
  })
})
