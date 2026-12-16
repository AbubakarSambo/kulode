import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OfflineQueueBanner } from './OfflineQueueBanner'
import { ordersApi } from '@/api/orders'
import { tablesApi } from '@/api/tables'
import { getQueuedActionSubject } from '@/lib/offlineOrderQueue'
import { useOfflineQueue } from '@/hooks/useOfflineQueue'

vi.mock('@/api/orders', () => ({ ordersApi: { get: vi.fn() } }))
vi.mock('@/api/tables', () => ({ tablesApi: { list: vi.fn() } }))
vi.mock('@/hooks/useOfflineQueue', () => ({ useOfflineQueue: vi.fn() }))
vi.mock('@/lib/offlineOrderQueue', () => ({
  getQueuedActionSubject: vi.fn(),
  discardFailedAction: vi.fn(),
  retryFailedAction: vi.fn(),
}))

const failed = (type: string) => ({
  id: 1,
  type,
  createdAt: '2026-12-08T09:52:00.000Z',
  errorMessage: 'Rejected',
})

function renderWith(entry: object) {
  vi.mocked(useOfflineQueue).mockReturnValue({ pending: [], failed: [entry] } as never)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OfflineQueueBanner />
    </QueryClientProvider>,
  )
}

describe('OfflineQueueBanner', () => {
  beforeEach(() => vi.clearAllMocks())

  it('names the table and total of the order a failed payment was for', async () => {
    vi.mocked(getQueuedActionSubject).mockResolvedValue({ orderId: 'order-1' })
    vi.mocked(ordersApi.get).mockResolvedValue({ total: 57000, table: { name: 'C1' } } as never)

    renderWith(failed('CLOSE_ORDER'))

    expect(await screen.findByText(/Table C1 · ₦57,000 · saved/)).toBeInTheDocument()
  })

  it('names the table and item count of an order that never reached the server', async () => {
    vi.mocked(getQueuedActionSubject).mockResolvedValue({ tableId: 'table-1', itemCount: 3 })
    vi.mocked(tablesApi.list).mockResolvedValue([{ id: 'table-1', name: 'B3' }] as never)

    renderWith(failed('CREATE_ORDER'))

    expect(await screen.findByText(/Table B3 · 3 items · saved/)).toBeInTheDocument()
  })
})
