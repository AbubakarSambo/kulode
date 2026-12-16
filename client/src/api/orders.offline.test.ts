import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ordersApi } from './orders'
import apiClient from './client'
import { enqueueAddItems, enqueueCloseOrder, enqueueCreateOrder } from '@/lib/offlineOrderQueue'

vi.mock('./client', () => ({ default: { post: vi.fn(), defaults: {} } }))
vi.mock('@/lib/offlineOrderQueue', () => ({
  LOCAL_ORDER_PREFIX: 'local:',
  enqueueCreateOrder: vi.fn().mockResolvedValue({ localOrderId: 'local:1' }),
  enqueueAddItems: vi.fn(),
  enqueueCloseOrder: vi.fn(),
}))

/** The id that went out with the request whose reply never came back. */
const sentId = () => (vi.mocked(apiClient.post).mock.calls[0][1] as { clientRequestId: string }).clientRequestId

// A request with no reply may still have reached the server, so the queued copy must carry the
// same id or the server carries it out a second time.
describe('a request that gets no reply is queued under the id it was sent with', () => {
  const items = [{ menuItemId: 'm1', quantity: 1 }]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(apiClient.post).mockRejectedValue(new Error('Network Error'))
  })

  it('create', async () => {
    await ordersApi.create({ items })
    expect(enqueueCreateOrder).toHaveBeenCalledWith({ items }, sentId())
  })

  it('add items', async () => {
    await ordersApi.addItems('order-1', items)
    expect(enqueueAddItems).toHaveBeenCalledWith('order-1', items, sentId())
  })

  it('close', async () => {
    await ordersApi.close('order-1', { paymentMethod: 'CASH' })
    expect(enqueueCloseOrder).toHaveBeenCalledWith('order-1', { paymentMethod: 'CASH' }, sentId())
  })
})
