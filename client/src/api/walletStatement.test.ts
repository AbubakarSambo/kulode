import { afterEach, describe, expect, it, vi } from 'vitest'
import { walletApi } from './wallet'

describe('walletApi.listAllTransactions', () => {
  afterEach(() => vi.restoreAllMocks())

  it('collects every page', async () => {
    const list = vi.spyOn(walletApi, 'listTransactions').mockImplementation(async (_id, filters) => ({
      data: [{ id: `tx-${filters?.page}` }] as never,
      meta: { total: 3, page: filters!.page!, limit: 100, totalPages: 3 },
    }))

    const all = await walletApi.listAllTransactions('c1')

    expect(all.map((t) => t.id)).toEqual(['tx-1', 'tx-2', 'tx-3'])
    expect(list).toHaveBeenCalledTimes(3)
  })
})
