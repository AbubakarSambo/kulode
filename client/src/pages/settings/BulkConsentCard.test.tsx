import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customersApi, type BulkConsentPreview } from '@/api'
import { BulkConsentCard } from './BulkConsentCard'

vi.mock('@/api', () => ({ customersApi: { bulkConsentPreview: vi.fn(), bulkRecordConsent: vi.fn(), undoBulkConsent: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const preview = (o: Partial<BulkConsentPreview> = {}): BulkConsentPreview => ({ regulars: 41, all: 176, optedOut: 0, batches: [], ...o })
const renderCard = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BulkConsentCard />
    </QueryClientProvider>,
  )

describe('BulkConsentCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(customersApi.bulkConsentPreview).mockResolvedValue(preview())
    vi.mocked(customersApi.bulkRecordConsent).mockResolvedValue({ batchId: 'b1', recorded: 41 })
    vi.mocked(customersApi.undoBulkConsent).mockResolvedValue({ removed: 41 })
  })

  it('says how many have a number but no recorded agreement', async () => {
    renderCard()
    expect(await screen.findByText(/176 customers have a phone number but no recorded agreement/)).toBeInTheDocument()
  })

  it('shows nothing when there is nobody to confirm and nothing to undo', async () => {
    vi.mocked(customersApi.bulkConsentPreview).mockResolvedValue(preview({ regulars: 0, all: 0 }))
    const { container } = renderCard()
    await waitFor(() => expect(customersApi.bulkConsentPreview).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('cannot confirm until the owner ticks the statement, and defaults to regulars', async () => {
    renderCard()
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm for my customers' }))
    const confirm = screen.getByRole('button', { name: 'Confirm for 41 customers' })
    expect(confirm).toBeDisabled()
    await userEvent.click(screen.getByLabelText(/gave us their number and agreed/))
    expect(confirm).toBeEnabled()
    await userEvent.click(confirm)
    await waitFor(() => expect(customersApi.bulkRecordConsent).toHaveBeenCalledWith('REGULARS'))
  })

  it('can cover every customer with a number instead', async () => {
    renderCard()
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm for my customers' }))
    await userEvent.click(screen.getByLabelText(/Every customer with a phone number/))
    await userEvent.click(screen.getByLabelText(/gave us their number and agreed/))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm for 176 customers' }))
    await waitFor(() => expect(customersApi.bulkRecordConsent).toHaveBeenCalledWith('ALL'))
  })

  it('lists recent batches with an undo, and says how many replied STOP', async () => {
    vi.mocked(customersApi.bulkConsentPreview).mockResolvedValue(
      preview({ all: 0, optedOut: 2, batches: [{ batchId: 'b1', customers: 41, recordedAt: '2026-12-05T10:00:00Z' }] }),
    )
    renderCard()
    expect(await screen.findByText(/Confirmed for 41 customers on 5 Dec/)).toBeInTheDocument()
    expect(screen.getByText(/2 customers replied STOP and will never be included/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(customersApi.undoBulkConsent).toHaveBeenCalledWith('b1'))
  })
})
