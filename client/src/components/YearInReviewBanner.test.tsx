import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/stores/auth'
import { reviewYearFor } from '@/lib/reviewYear'
import { YearInReviewBanner } from './YearInReviewBanner'

const setUser = (roles: string[], posMode = 'RESTAURANT') =>
  useAuthStore.setState({ user: { id: 'u', roles, organization: { posMode } } as never })
const renderBanner = (now: Date) =>
  render(
    <MemoryRouter>
      <YearInReviewBanner now={now} />
    </MemoryRouter>,
  )

describe('YearInReviewBanner', () => {
  beforeEach(() => {
    localStorage.clear()
    setUser(['ADMIN'])
  })

  it('knows which year to look back on', () => {
    expect(reviewYearFor(new Date('2026-12-05'))).toBe(2026)
    expect(reviewYearFor(new Date('2027-01-20'))).toBe(2026)
    expect(reviewYearFor(new Date('2027-03-01'))).toBeNull()
  })

  it('invites an admin in December', () => {
    renderBanner(new Date('2026-12-05'))
    expect(screen.getByText('Your 2026 in review is ready')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Take a look' })).toHaveAttribute('href', '/year-in-review')
  })

  it('stays away the rest of the year, for staff, and for retail', () => {
    renderBanner(new Date('2026-06-05'))
    expect(screen.queryByText(/in review is ready/)).not.toBeInTheDocument()
  })

  it('is not shown to a waiter', () => {
    setUser(['WAITER'])
    renderBanner(new Date('2026-12-05'))
    expect(screen.queryByText(/in review is ready/)).not.toBeInTheDocument()
  })

  it('is not shown to a retail business', () => {
    setUser(['ADMIN'], 'RETAIL')
    renderBanner(new Date('2026-12-05'))
    expect(screen.queryByText(/in review is ready/)).not.toBeInTheDocument()
  })

  it('stays dismissed once closed', async () => {
    const { unmount } = renderBanner(new Date('2026-12-05'))
    await userEvent.click(screen.getByLabelText('Dismiss'))
    expect(screen.queryByText(/in review is ready/)).not.toBeInTheDocument()
    unmount()
    renderBanner(new Date('2026-12-10'))
    expect(screen.queryByText(/in review is ready/)).not.toBeInTheDocument()
  })
})
