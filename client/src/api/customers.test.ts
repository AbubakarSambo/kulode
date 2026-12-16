import { describe, it, expect, vi } from 'vitest'
import apiClient from './client'
import { customersApi } from './customers'

vi.mock('./client', () => ({ default: { get: vi.fn().mockResolvedValue({ data: { data: {} } }) } }))

const requested = () => String(vi.mocked(apiClient.get).mock.lastCall?.[0])

describe('customersApi.list', () => {
  it('asks for customers added from transfers when the caller wants them', async () => {
    await customersApi.list({ search: 'ada', includeUnconfirmed: true })
    expect(requested()).toContain('includeUnconfirmed=true')
  })

  it('leaves them out otherwise', async () => {
    await customersApi.list({ search: 'ada' })
    expect(requested()).not.toContain('includeUnconfirmed')
  })
})
