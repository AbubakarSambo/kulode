import { beforeEach, describe, expect, it, vi } from 'vitest'

const { post, enqueueCreateOrder, enqueueAddItems, enqueueCloseOrder } = vi.hoisted(() => ({
  post: vi.fn(),
  enqueueCreateOrder: vi.fn(),
  enqueueAddItems: vi.fn(),
  enqueueCloseOrder: vi.fn(),
}))

vi.mock('./client', () => ({ default: { post } }))
vi.mock('@/lib/offlineOrderQueue', () => ({
  enqueueCreateOrder,
  enqueueAddItems,
  enqueueCloseOrder,
  flushOfflineQueue: vi.fn(),
  LOCAL_ORDER_PREFIX: 'local:',
}))

import { ordersApi } from './orders'

const items = [{ menuItemId: 'menu-1', quantity: 5 }]
const sentId = () => (post.mock.calls[0][1] as { clientRequestId: string }).clientRequestId

// The server may have saved a request whose reply never arrived, so the queued retry has to
// carry the same id or it is saved, printed and billed a second time.
describe('a request that gets no reply is queued under the id it was sent with', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    post.mockRejectedValue(new Error('Network Error'))
    enqueueCreateOrder.mockResolvedValue({ localOrderId: 'local:1' })
  })

  it('new order', async () => {
    await ordersApi.create({ items })
    expect(enqueueCreateOrder).toHaveBeenCalledWith({ items }, sentId())
  })

  it('added items', async () => {
    await ordersApi.addItems('order-1', items)
    expect(enqueueAddItems).toHaveBeenCalledWith('order-1', items, sentId())
  })

  it('payment', async () => {
    await ordersApi.close('order-1', { paymentMethod: 'CASH', amount: 2000 })
    expect(enqueueCloseOrder).toHaveBeenCalledWith('order-1', { paymentMethod: 'CASH', amount: 2000 }, sentId())
  })
})
