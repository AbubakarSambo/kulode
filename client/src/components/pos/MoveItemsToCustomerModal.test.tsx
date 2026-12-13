import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MoveItemsToCustomerModal } from './MoveItemsToCustomerModal'
import { ordersApi, walletApi } from '@/api'
import type { Order } from '@/types'

vi.mock('@/api', () => ({
  ordersApi: { moveItemsToCustomer: vi.fn() },
  walletApi: { getBalance: vi.fn() },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
// A plain select stands in for the searchable one.
vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof import('@/components/ui')>()),
  SearchableSelect: ({ options, value, onChange }: { options: { id: string; label: string }[]; value: string; onChange: (v: string) => void }) => (
    <select aria-label="Move to" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pick</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  ),
}))

const order = {
  id: 'o1',
  customerId: 'nero',
  customer: { id: 'nero', name: 'Mr Nero' },
  subtotal: 1909500,
  vatAmount: 143212.5,
  entertainmentTaxAmount: 0,
  serviceChargeAmount: 47737.5,
  items: [
    { id: 'pitcher', itemName: 'Pitcher', quantity: 1, unitPrice: 9500, amount: 9500 },
    { id: 'bottle', itemName: 'Bottle', quantity: 2, unitPrice: 950000, amount: 1900000 },
  ],
} as unknown as Order

function renderModal(onMoved = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MoveItemsToCustomerModal
        order={order}
        isOpen
        onClose={() => {}}
        customerOptions={[{ id: 'nero', label: 'Mr Nero' }, { id: 'richard', label: 'Mr. Richard' }]}
        onCustomerSearch={() => {}}
        onMoved={onMoved}
      />
    </QueryClientProvider>,
  )
  return onMoved
}

describe('MoveItemsToCustomerModal', () => {
  beforeEach(() => {
    vi.mocked(walletApi.getBalance).mockResolvedValue({ balance: -176891 } as never)
    vi.mocked(ordersApi.moveItemsToCustomer).mockResolvedValue({ id: 'o2', customerId: 'richard', customer: { name: 'Mr. Richard' } } as never)
  })

  it('moves one of two bottles to the picked customer, with tax and service charge', async () => {
    const user = userEvent.setup()
    const onMoved = renderModal()
    await user.click(screen.getByLabelText('Move Bottle'))
    await user.click(screen.getByLabelText('One fewer Bottle'))
    await user.selectOptions(screen.getByLabelText('Move to'), 'richard')
    await user.type(screen.getByPlaceholderText(/His bottle/), 'His bottle')
    expect(screen.queryByRole('option', { name: 'Mr Nero' })).toBeNull()

    await user.click(screen.getByRole('button', { name: /Move ₦1,045,000/ }))
    await waitFor(() => expect(onMoved).toHaveBeenCalled())
    expect(ordersApi.moveItemsToCustomer).toHaveBeenCalledWith('o1', {
      items: [{ itemId: 'bottle', quantity: 1 }],
      toCustomerId: 'richard',
      reason: 'His bottle',
    })
  })

  it('points to Reassign when everything is picked', async () => {
    const user = userEvent.setup()
    renderModal()
    await user.click(screen.getByLabelText('Move Pitcher'))
    await user.click(screen.getByLabelText('Move Bottle'))
    expect(screen.getByText(/Use Reassign payment instead/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Move ₦/ })).toBeDisabled()
  })
})
