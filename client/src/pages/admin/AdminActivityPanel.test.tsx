import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { platformApi } from '@/api/platform'
import { AdminActivityPanel } from './AdminActivityPanel'

vi.mock('@/api/platform', () => ({ platformApi: { getAdminActivity: vi.fn() } }))

const onOpen = vi.fn()

describe('AdminActivityPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(platformApi.getAdminActivity).mockResolvedValue({
      organizations: [
        {
          id: 'o1',
          name: 'Busy Bar',
          lastSeenAt: '2026-12-12T11:30:00Z',
          admins: [
            { id: 'a', name: 'Ada Obi', email: 'ada@example.com', role: 'SUPER_ADMIN', lastSeenAt: '2026-12-12T11:30:00Z', lastLoginAt: null },
          ],
        },
        { id: 'o2', name: 'Empty Cafe', lastSeenAt: null, admins: [] },
      ],
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AdminActivityPanel onOpenOrganization={onOpen} />
      </QueryClientProvider>,
    )
  })

  it('shows each admin in Lagos time, and says when there is nothing yet', async () => {
    expect(await screen.findByText('Ada Obi')).toBeInTheDocument()
    expect(screen.getByText(/12 Dec.*12:30/)).toBeInTheDocument()
    expect(screen.getByText('Not yet')).toBeInTheDocument()
    expect(screen.getByText('No active admin')).toBeInTheDocument()
  })

  it('searches by person and opens the organization', async () => {
    fireEvent.change(await screen.findByLabelText('Search organizations or admins'), { target: { value: 'ada@' } })

    expect(screen.queryByText('Empty Cafe')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Busy Bar'))
    expect(onOpen).toHaveBeenCalledWith('o1')
  })
})
