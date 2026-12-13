import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { invoicesApi } from '@/api'
import { WriteOffDialog, WriteOffHistory } from './WriteOff'

vi.mock('@/api', () => ({ invoicesApi: { writeOff: vi.fn(), writeOffs: vi.fn(), undoWriteOff: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

describe('WriteOffDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(invoicesApi.writeOff).mockResolvedValue({ status: 'PAID', total: 300000, writtenOffAmount: 50000 })
  })
  const open = () => wrap(<WriteOffDialog invoiceId="inv-1" balance={50000} isOpen onClose={vi.fn()} />)

  it('writes off the whole balance by default, for the chosen reason', async () => {
    open()
    expect(screen.getByRole('button', { name: /Write off ₦50,000/ })).toBeEnabled()
    await userEvent.selectOptions(screen.getByLabelText('Reason'), 'DISPUTED')
    await userEvent.type(screen.getByLabelText(/Note/), 'Settled at 300k')
    await userEvent.click(screen.getByRole('button', { name: /Write off ₦50,000/ }))
    await waitFor(() => expect(invoicesApi.writeOff).toHaveBeenCalledWith('inv-1', { reason: 'DISPUTED', note: 'Settled at 300k' }))
  })

  it('can write off part of it', async () => {
    open()
    await userEvent.type(screen.getByLabelText('Amount to write off'), '20000')
    await userEvent.click(screen.getByRole('button', { name: /Write off ₦20,000/ }))
    await waitFor(() => expect(invoicesApi.writeOff).toHaveBeenCalledWith('inv-1', { reason: 'DISPUTED', amount: 20000 }))
  })

  it('refuses more than the balance', async () => {
    open()
    await userEvent.type(screen.getByLabelText('Amount to write off'), '60000')
    expect(screen.getByText(/Enter an amount up to/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Write off/ })).toBeDisabled()
  })
})

describe('WriteOffHistory', () => {
  beforeEach(() => vi.clearAllMocks())
  const entry = { id: 'wo-1', amount: '50000.00', reason: 'DISPUTED' as const, note: 'Settled at 300k', createdAt: '2026-12-05T10:00:00Z', reversedAt: null }

  it('lists what was written off, and lets an admin reverse it', async () => {
    vi.mocked(invoicesApi.writeOffs).mockResolvedValue([entry])
    vi.mocked(invoicesApi.undoWriteOff).mockResolvedValue({ status: 'PARTIALLY_PAID', total: 350000 })
    wrap(<WriteOffHistory invoiceId="inv-1" canUndo />)
    expect(await screen.findByText('₦50,000')).toBeInTheDocument()
    expect(screen.getByText('Disputed, settled for less')).toBeInTheDocument()
    expect(screen.getByText('Settled at 300k')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reverse' }))
    await waitFor(() => expect(invoicesApi.undoWriteOff).toHaveBeenCalledWith('inv-1', 'wo-1'))
  })

  it('has no reverse button for someone who cannot, or for one already reversed', async () => {
    vi.mocked(invoicesApi.writeOffs).mockResolvedValue([entry, { ...entry, id: 'wo-2', reversedAt: '2026-12-06T10:00:00Z' }])
    wrap(<WriteOffHistory invoiceId="inv-1" canUndo={false} />)
    await screen.findAllByText('₦50,000')
    expect(screen.queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument()
    expect(screen.getByText(/Reversed 6 Dec 2026/)).toBeInTheDocument()
  })

  it('shows nothing when there are none', async () => {
    vi.mocked(invoicesApi.writeOffs).mockResolvedValue([])
    const { container } = wrap(<WriteOffHistory invoiceId="inv-1" canUndo />)
    await waitFor(() => expect(invoicesApi.writeOffs).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
