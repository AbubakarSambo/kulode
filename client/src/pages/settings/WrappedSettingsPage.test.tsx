import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { wrappedApi, type WrappedSettings } from '@/api'
import { WrappedSettingsPage } from './WrappedSettingsPage'

vi.mock('@/api', () => ({
  wrappedApi: { getSettings: vi.fn(), setEnabled: vi.fn(), generate: vi.fn(), getLinks: vi.fn(), setRevoked: vi.fn() },
}))
vi.mock('@/components/layout', () => ({ Header: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const settings = (o: Partial<WrappedSettings> = {}): WrappedSettings => ({ enabled: false, available: true, year: 2026, links: 0, lastGeneratedAt: null, ...o })

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WrappedSettingsPage />
    </QueryClientProvider>,
  )
}

describe('WrappedSettingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings())
    vi.mocked(wrappedApi.getLinks).mockResolvedValue([])
  })

  it('starts off, with no build button until the owner opts in', async () => {
    renderPage()
    expect(await screen.findByLabelText(/Let my regulars see their year/)).not.toBeChecked()
    expect(screen.queryByText(/Build 2026 reviews/)).not.toBeInTheDocument()
  })

  it('says plainly that no spend is shown', async () => {
    renderPage()
    expect(await screen.findByText(/never shows what anyone spent/)).toBeInTheDocument()
  })

  it('switches on', async () => {
    vi.mocked(wrappedApi.setEnabled).mockResolvedValue(settings({ enabled: true }))
    renderPage()
    await userEvent.click(await screen.findByLabelText(/Let my regulars see their year/))
    expect(wrappedApi.setEnabled).toHaveBeenCalledWith(true)
  })

  it('builds the reviews and lists each diner with a link', async () => {
    vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings({ enabled: true, links: 2 }))
    vi.mocked(wrappedApi.getLinks).mockResolvedValue([
      { customerId: 'c1', name: 'Ada Obi', phone: '0803', visits: 12, token: 't1', revoked: false },
      { customerId: 'c2', name: 'Ben Eze', phone: null, visits: 5, token: 't2', revoked: true },
    ])
    vi.mocked(wrappedApi.generate).mockResolvedValue({ year: 2026, generated: 2, customersWithOrders: 3 })
    renderPage()
    expect(await screen.findByText('Ada Obi')).toBeInTheDocument()
    expect(screen.getByText(/12 visits · 0803/)).toBeInTheDocument()
    expect(screen.getByText(/link off/)).toBeInTheDocument()
    expect(screen.getAllByText('Copy link')).toHaveLength(1) // the turned-off diner has no link to copy
    await userEvent.click(screen.getByText('Refresh 2026 reviews'))
    expect(wrappedApi.generate).toHaveBeenCalled()
  })

  it('turns one diner off', async () => {
    vi.mocked(wrappedApi.getSettings).mockResolvedValue(settings({ enabled: true, links: 1 }))
    vi.mocked(wrappedApi.getLinks).mockResolvedValue([{ customerId: 'c1', name: 'Ada Obi', phone: null, visits: 3, token: 't1', revoked: false }])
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
})
