import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { yearReviewApi, type OwnerYearReview } from '@/api'
import { OwnerYearReviewPage } from './OwnerYearReviewPage'

vi.mock('@/api', () => ({ yearReviewApi: { get: vi.fn() } }))
vi.mock('@/components/layout', () => ({ Header: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const data = (review: OwnerYearReview['review']): OwnerYearReview => ({ year: 2026, restaurant: { name: 'The Courtyard', logo: null }, currency: 'NGN', review })
const full = {
  year: 2026, startedOn: null,
  totals: { orders: 1200, sales: 48_000_000, averageOrder: 40_000 },
  previous: { orders: 1000, sales: 30_000_000 },
  bestMonth: { month: 12, name: 'December', orders: 300, sales: 15_000_000 },
  topWeekday: { name: 'Friday', orders: 260 }, peakHour: 20, biggestDay: null,
  topMeal: { name: 'Jollof Rice', quantity: 540 }, topDrink: null, topItems: [], riser: null,
  customers: { identified: 400, newThisYear: 120, regulars: 90, topRegulars: [] }, team: [],
}
const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <OwnerYearReviewPage />
    </QueryClientProvider>,
  )

describe('OwnerYearReviewPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never
  })

  it('shows the year at a glance, with last year compared', async () => {
    vi.mocked(yearReviewApi.get).mockResolvedValue(data(full as never))
    renderPage()
    expect(await screen.findByText('1,200')).toBeInTheDocument()
    expect(screen.getByText('Up 20% on 2025')).toBeInTheDocument() // orders
    expect(screen.getByText('Up 60% on 2025')).toBeInTheDocument() // sales
    expect(screen.getByText('Regulars')).toBeInTheDocument()
  })

  it('says so when there are too few orders', async () => {
    vi.mocked(yearReviewApi.get).mockResolvedValue(data(null))
    renderPage()
    expect(await screen.findByText(/aren't enough orders/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Watch your year' })).not.toBeInTheDocument()
  })

  it('plays the story and can be closed', async () => {
    vi.mocked(yearReviewApi.get).mockResolvedValue(data(full as never))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Watch your year' }))
    expect(screen.getByRole('region', { name: 'The Courtyard, 2026 in review' })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Close'))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('keeps sales out of shared pictures by default', async () => {
    vi.mocked(yearReviewApi.get).mockResolvedValue(data(full as never))
    renderPage()
    expect(await screen.findByLabelText(/Include sales in the pictures/)).not.toBeChecked()
  })
})
