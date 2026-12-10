import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TablesFloorPage } from './TablesFloorPage'
import { ordersApi, tablesApi, orderTypesApi } from '@/api'
import type { OrderSummary } from '@/api/orders'

vi.mock('@/api', () => ({
  ordersApi: { listSummary: vi.fn() },
  tablesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), markCleaned: vi.fn() },
  orderTypesApi: { list: vi.fn() },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/hooks/useHeldToOwnTables', () => ({
  useHeldToOwnTables: () => false,
  orderOwnerId: (o: { waiter?: { id: string }; createdBy?: { id: string } }) => o.waiter?.id ?? o.createdBy?.id,
}))
const navigate = vi.fn()
vi.mock('react-router-dom', async (orig) => ({ ...(await orig<typeof import('react-router-dom')>()), useNavigate: () => navigate }))
vi.mock('@/stores/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) => selector({ user: { id: 'u1', roles: ['WAITER'] } }),
}))

const table = (id: string, name: string, status: 'AVAILABLE' | 'OCCUPIED') => ({
  id, name, status, capacity: 4, section: 'Main', sortOrder: 0, isActive: true,
})

function order(id: string, tableId: string, total: number, createdAt: string, items = 2): OrderSummary {
  return {
    id, tableId, table: { id: tableId, name: 'Table 1' }, customer: null, status: 'OPEN', total, amountPaid: 0,
    source: 'Dine In', createdAt, waiter: { id: 'u1', firstName: 'Ada', lastName: 'Obi' }, _count: { items },
  } as unknown as OrderSummary
}
const page = (data: OrderSummary[]) => ({ data, meta: { total: data.length, page: 1, limit: 100, totalPages: 1 } })

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TablesFloorPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('TablesFloorPage — split bills on one table', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orderTypesApi.list).mockResolvedValue([])
    vi.mocked(tablesApi.list).mockResolvedValue([table('t1', 'Table 1', 'OCCUPIED'), table('t2', 'Table 2', 'OCCUPIED')] as never)
  })

  it('shows a bills badge and the combined total for a table with two open bills', async () => {
    vi.mocked(ordersApi.listSummary).mockResolvedValue(
      page([order('a', 't1', 3000, '2026-12-10T10:00:00Z'), order('b', 't1', 4500, '2026-12-10T10:05:00Z'), order('c', 't2', 1000, '2026-12-10T10:01:00Z')]),
    )
    renderPage()

    expect(await screen.findByText('2 bills')).toBeInTheDocument()
    expect(screen.getByText(/7,500/)).toBeInTheDocument()
    // The single-bill table gets no badge.
    expect(screen.getAllByText(/bills?$/i)).toHaveLength(1)
  })

  it('asks which bill to open when a split table is tapped, oldest first', async () => {
    const bills = [order('b', 't1', 4500, '2026-12-10T10:05:00Z', 1), order('a', 't1', 3000, '2026-12-10T10:00:00Z', 3)]
    vi.mocked(ordersApi.listSummary).mockResolvedValue(page(bills))
    renderPage()

    await userEvent.click(await screen.findByText('Table 1'))
    expect(await screen.findByText('Bill 1')).toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()

    await userEvent.click(screen.getByText('Bill 2'))
    expect(navigate).toHaveBeenCalledWith('/pos/orders/b')
    // Bill 1 is the older one ('a') — listing is by creation time, not API order.
  })

  it('still jumps straight into the order when the table has just one bill', async () => {
    vi.mocked(ordersApi.listSummary).mockResolvedValue(page([order('a', 't1', 3000, '2026-12-10T10:00:00Z')]))
    renderPage()

    await userEvent.click(await screen.findByText('Table 1'))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/pos/orders/a'))
    expect(screen.queryByText('Bill 1')).not.toBeInTheDocument()
  })
})
