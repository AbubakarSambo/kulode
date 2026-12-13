import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { customersApi } from '@/api'
import { MessageConsentRow } from './MessageConsentRow'

vi.mock('@/api', () => ({ customersApi: { setMessageConsent: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const renderRow = (customer: { id: string; phone?: string; messageConsentAt?: string | null }) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MessageConsentRow customer={customer as never} />
    </QueryClientProvider>,
  )

describe('MessageConsentRow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(customersApi.setMessageConsent).mockResolvedValue({} as never)
  })

  it('records consent for a customer with a number', async () => {
    renderRow({ id: 'c1', phone: '+2349053018005', messageConsentAt: null })
    await userEvent.click(screen.getByLabelText(/agrees to receive offers, rewards and updates/i))
    await waitFor(() => expect(customersApi.setMessageConsent).toHaveBeenCalledWith('c1', true))
  })

  it('shows when it was recorded and lets staff remove it', async () => {
    renderRow({ id: 'c1', phone: '+2349053018005', messageConsentAt: '2026-12-05T10:00:00Z' })
    expect(screen.getByText(/Recorded 5 Dec 2026/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => expect(customersApi.setMessageConsent).toHaveBeenCalledWith('c1', false))
  })

  it('cannot be ticked without a phone number', () => {
    renderRow({ id: 'c1', messageConsentAt: null })
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByText('Add a phone number first.')).toBeInTheDocument()
  })
})
