import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { groupDashboardApi, type GroupSalesFigures } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { AllBusinessesPage } from './AllBusinessesPage'

const mutate = vi.fn()
const navigate = vi.fn()

vi.mock('@/api', () => ({ groupDashboardApi: { getSummary: vi.fn() } }))
vi.mock('@/components/layout', () => ({ Header: ({ action }: { action?: React.ReactNode }) => <div>{action}</div> }))
vi.mock('@/hooks', () => ({ useSwitchOrganization: () => ({ mutate, isPending: false }) }))
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}))

const figures = (total: number, extra: Partial<GroupSalesFigures> = {}): GroupSalesFigures => ({
  sales: { total, change: 10, paymentCount: 2 },
  closedOrders: 4,
  open: { count: 1, amount: 700 },
  paid: total,
  other: 0,
  complimentary: 0,
  owed: 0,
  ...extra,
})

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AllBusinessesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AllBusinessesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ user: { id: 'u1', organizationId: 'o1', roles: ['SUPER_ADMIN'] } as never })
    vi.mocked(groupDashboardApi.getSummary).mockResolvedValue({
      totals: { ...figures(9000), failedCount: 0 },
      businesses: [
        { organizationId: 'o1', organizationName: 'Cafe One', summary: figures(6000) },
        { organizationId: 'o2', organizationName: 'Shop Two', summary: figures(3000) },
      ],
    })
  })

  it('shows today for every business, with open orders counted', async () => {
    renderPage()
    expect(await screen.findByText('Cafe One')).toBeInTheDocument()
    expect(screen.getByText('Shop Two')).toBeInTheDocument()
    expect(screen.getByText('Total sales · 2 businesses')).toBeInTheDocument()
    expect(screen.getAllByText('5 orders')).toHaveLength(3)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(groupDashboardApi.getSummary).toHaveBeenCalledWith({ period: 'TODAY' })
  })

  it('leaves open orders out of any period other than today', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Cafe One')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Period' }), 'LAST_MONTH')
    expect(await screen.findAllByText('4 orders')).toHaveLength(3)
    expect(screen.queryByText('Open')).not.toBeInTheDocument()
  })

  it('shows US dollar items beside the naira totals', async () => {
    vi.mocked(groupDashboardApi.getSummary).mockResolvedValue({
      totals: { ...figures(9000, { usd: { total: 60, openTotal: 5 } }), failedCount: 0 },
      businesses: [{ organizationId: 'o1', organizationName: 'Cafe One', summary: figures(9000, { usd: { total: 60, openTotal: 5 } }) }],
    })
    renderPage()
    await screen.findByText('Cafe One')
    expect(screen.getAllByText('+ $60', { exact: false })).toHaveLength(2)
    expect(screen.getAllByText(/700.* \+ \$5$/)).toHaveLength(2)
  })

  it('switches into another business and opens its dashboard on the same period', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /Shop Two/ }))
    expect(mutate).toHaveBeenCalledWith({ organizationId: 'o2', to: '/pos/dashboard?period=TODAY' })
    expect(navigate).not.toHaveBeenCalled()
  })

  it('goes straight to the dashboard for the business already open', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /Cafe One/ }))
    expect(navigate).toHaveBeenCalledWith('/pos/dashboard?period=TODAY')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('says the total is incomplete when a business could not be loaded', async () => {
    vi.mocked(groupDashboardApi.getSummary).mockResolvedValue({
      totals: { ...figures(6000), failedCount: 1 },
      businesses: [
        { organizationId: 'o1', organizationName: 'Cafe One', summary: figures(6000) },
        { organizationId: 'o2', organizationName: 'Shop Two', summary: null },
      ],
    })
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent("1 business couldn't be loaded and isn't in this total")
    expect(screen.getByText('Total sales · 1 business')).toBeInTheDocument()
    expect(screen.getByText("Couldn't load these figures.")).toBeInTheDocument()
  })
})
