import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OrderPage } from './OrderPage'
import { PaymentCallbackPage } from '@/pages/payment/PaymentCallback'
import { onlineOrderingApi } from '@/api/onlineOrdering'

vi.mock('@/api/onlineOrdering', () => ({ onlineOrderingApi: { getMenu: vi.fn(), checkout: vi.fn() } }))
vi.mock('@/api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/lib/posthog', () => ({ posthog: { capture: vi.fn() } }))

const menu = {
  restaurant: { name: 'Demo Kitchen', logo: null, phone: null, address: null },
  open: true,
  opensAt: '00:00',
  closesAt: '23:59',
  pickupEnabled: true,
  deliveryEnabled: false,
  deliveryFee: 0,
  categories: [{ id: 'c', name: 'Mains', items: [{ id: 'd1', name: 'Jollof', description: null, price: 4000, imageUrl: null }] }],
}

const at = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/order/:slug" element={<OrderPage />} />
          <Route path="/payment/callback" element={<PaymentCallbackPage />} />
          <Route path="/order-status/:reference" element={<p>status page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

describe('online ordering pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(onlineOrderingApi.getMenu).mockResolvedValue(menu)
  })

  it('sends ids and quantities only, and shows the server total before payment', async () => {
    vi.mocked(onlineOrderingApi.checkout).mockResolvedValue({
      reference: 'ONL-1', paymentUrl: 'https://pay.example', subtotal: 8000, vatAmount: 0, entertainmentTaxAmount: 0,
      serviceChargeAmount: 0, deliveryFee: 0, total: 8000, processingFee: 223.5, amountToPay: 8223.5,
    })
    const user = userEvent.setup()
    at('/order/demo?src=instagram')

    await user.click(await screen.findByRole('button', { name: 'Add Jollof' }))
    await user.click(screen.getByRole('button', { name: 'Add one Jollof' }))
    await user.click(screen.getByRole('button', { name: /View order/ }))
    await user.type(screen.getByLabelText('Your name'), 'Ada')
    await user.type(screen.getByLabelText('Phone number'), '08031234511')
    await user.click(screen.getByRole('button', { name: 'See total and pay' }))

    expect(await screen.findByRole('button', { name: 'Pay ₦8,223.50' })).toBeInTheDocument()
    expect(onlineOrderingApi.checkout).toHaveBeenCalledWith('demo', {
      clientRequestId: expect.any(String),
      name: 'Ada',
      phone: '08031234511',
      fulfilment: 'PICKUP',
      address: undefined,
      notes: undefined,
      source: 'instagram',
      items: [{ menuItemId: 'd1', quantity: 2 }],
    })
  })

  it('shows the pack price on the dish, and the packs as their own line on the review', async () => {
    vi.mocked(onlineOrderingApi.getMenu).mockResolvedValue({
      ...menu,
      categories: [{ id: 'c', name: 'Mains', items: [{ id: 'd1', name: 'Jollof', description: null, price: 4000, imageUrl: null, packPrice: 700 }] }],
    })
    vi.mocked(onlineOrderingApi.checkout).mockResolvedValue({
      reference: 'ONL-2', paymentUrl: 'https://pay.example', subtotal: 8700, packsAmount: 700, vatAmount: 0, entertainmentTaxAmount: 0,
      serviceChargeAmount: 0, deliveryFee: 0, total: 8700, processingFee: 200, amountToPay: 8900,
    })
    const user = userEvent.setup()
    at('/order/demo')
    expect(await screen.findByText(/\+ ₦700 takeaway pack/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Add Jollof' }))
    await user.click(screen.getByRole('button', { name: /View order/ }))
    await user.type(screen.getByLabelText('Your name'), 'Ada')
    await user.type(screen.getByLabelText('Phone number'), '08031234511')
    await user.click(screen.getByRole('button', { name: 'See total and pay' }))
    expect(await screen.findByText('Takeaway packs')).toBeInTheDocument()
    expect(screen.getByText('Food and drinks').parentElement).toHaveTextContent('₦8,000')
  })

  it('narrows the menu as the guest searches, keeping what is in the basket', async () => {
    const user = userEvent.setup()
    at('/order/demo')
    await user.click(await screen.findByRole('button', { name: 'Add Jollof' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search the menu' }), 'suya')
    expect(screen.getByText(/Nothing on the menu matches/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /View order · 1 item/ })).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'mains jol')
    expect(screen.getByText('Jollof')).toBeInTheDocument()
  })

  it('moves a guest returning from Paystack to their order page', async () => {
    at('/payment/callback?reference=ONL-abc')
    expect(await screen.findByText('status page')).toBeInTheDocument()
  })

  it('makes the guest pick an area when the restaurant prices by area', async () => {
    vi.mocked(onlineOrderingApi.getMenu).mockResolvedValue({
      ...menu,
      deliveryEnabled: true,
      pickupEnabled: false,
      deliveryAreas: [{ id: 'a1', name: 'Gwarinpa', price: 3500 }],
    })
    vi.mocked(onlineOrderingApi.checkout).mockResolvedValue({
      reference: 'ONL-1', paymentUrl: 'https://pay.example', subtotal: 4000, vatAmount: 0, entertainmentTaxAmount: 0,
      serviceChargeAmount: 0, deliveryFee: 3500, total: 7500, processingFee: 0, amountToPay: 7500,
    })
    const user = userEvent.setup()
    at('/order/demo')

    await user.click(await screen.findByRole('button', { name: 'Add Jollof' }))
    await user.click(screen.getByRole('button', { name: /View order/ }))
    await user.type(screen.getByLabelText('Your name'), 'Ada')
    await user.type(screen.getByLabelText('Phone number'), '08031234511')
    await user.type(screen.getByLabelText('Delivery address'), '4 Sample Close')
    await user.selectOptions(screen.getByLabelText('Delivery area'), 'a1')
    await user.click(screen.getByRole('button', { name: 'See total and pay' }))

    expect(await screen.findByText('Delivery to Gwarinpa')).toBeInTheDocument()
    expect(onlineOrderingApi.checkout).toHaveBeenCalledWith('demo', expect.objectContaining({ deliveryAreaId: 'a1' }))
  })
})
