import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { orgSetupsApi, type OrgSetup } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { BusinessSetupsPage } from './BusinessSetupsPage'

vi.mock('@/api', () => ({
  orgSetupsApi: { list: vi.fn(), create: vi.fn(), updateOwner: vi.fn(), invite: vi.fn(), resendInvite: vi.fn() },
}))
vi.mock('@/components/layout', () => ({ Header: ({ action }: { action?: React.ReactNode }) => <div>{action}</div> }))
vi.mock('@/hooks', () => ({ useSwitchOrganization: () => ({ mutate: vi.fn(), isPending: false }) }))

const setup: OrgSetup = {
  id: 's1',
  organizationId: 'o1',
  organizationName: 'Cafe One',
  owner: { firstName: 'Ola', lastName: 'Wale', email: 'owner@example.com' },
  ownerHasSignedIn: false,
  manager: { name: 'Staff Person', email: 'staff@example.com' },
  createdAt: '2026-12-01T09:00:00Z',
  invitedAt: null,
  accessExpiresAt: null,
  accessActive: true,
  canOpen: true,
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <BusinessSetupsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('BusinessSetupsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ user: { id: 'u1', roles: ['ADMIN'], isPlatformManager: true } as never })
    vi.mocked(orgSetupsApi.list).mockResolvedValue([setup])
    vi.mocked(orgSetupsApi.invite).mockResolvedValue({ ...setup, emailSent: true })
  })

  it('warns that test data is deleted before inviting, and only invites on confirm', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: 'Invite owner' }))
    expect(screen.getByText(/permanently delete test orders/)).toBeInTheDocument()
    expect(orgSetupsApi.invite).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Clear test data and invite' }))
    expect(vi.mocked(orgSetupsApi.invite).mock.calls[0][0]).toBe('s1')
  })

  it('offers only a resend once the owner has been invited', async () => {
    vi.mocked(orgSetupsApi.list).mockResolvedValue([
      { ...setup, invitedAt: '2026-12-01T10:00:00Z', accessExpiresAt: '2026-12-15T10:00:00Z' },
    ])
    renderPage()
    expect(await screen.findByRole('button', { name: 'Resend invite' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Invite owner' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change owner' })).not.toBeInTheDocument()
  })
})
