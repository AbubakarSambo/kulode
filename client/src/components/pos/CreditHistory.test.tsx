import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CreditHistory } from './CreditHistory'

const change = (id: string, newLimit: number, firstName: string) => ({
  id,
  previousLimit: 0,
  newLimit,
  createdAt: '2026-12-07T09:00:00.000Z',
  changedBy: { firstName, lastName: 'Bello' },
})

describe('CreditHistory', () => {
  it('names who set the current limit, and shows earlier changes on request', () => {
    render(<CreditHistory creditLimit={50000} changes={[change('b', 50000, 'Amaka'), change('a', 20000, 'Tunde')]} />)
    expect(screen.getByText('Amaka Bello')).toBeTruthy()
    expect(screen.queryByText(/Tunde/)).toBeNull()
    fireEvent.click(screen.getByText('Earlier changes'))
    expect(screen.getByText(/Tunde Bello/)).toBeTruthy()
  })

  it('says so when a limit predates the record', () => {
    render(<CreditHistory creditLimit={5000} changes={[]} />)
    expect(screen.getByText('Who set this limit was not recorded.')).toBeTruthy()
  })

  it('shows nothing for a customer who never had credit', () => {
    const { container } = render(<CreditHistory creditLimit={0} />)
    expect(container.innerHTML).toBe('')
  })
})
