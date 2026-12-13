import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect } from 'vitest'
import { UnprintedItemsNotice } from './UnprintedItemsNotice'

const items = [
  { id: '1', name: 'Ram Skewer', categories: [{ id: 's', name: 'SUNDAY Suya' }] },
  { id: '2', name: 'Suya Wings', categories: [{ id: 's', name: 'SUNDAY Suya' }] },
  { id: '3', name: 'Broken Glass Fee', categories: [] },
]

const renderIt = (props: Parameters<typeof UnprintedItemsNotice>[0]) =>
  render(<MemoryRouter><UnprintedItemsNotice {...props} /></MemoryRouter>)

describe('UnprintedItemsNotice', () => {
  it('says how many items print nowhere and which categories to link', async () => {
    renderIt({ items, showPrintersLink: true })
    expect(screen.getByText("3 menu items don't print anywhere")).toBeInTheDocument()
    expect(screen.getByText(/SUNDAY Suya/)).toHaveTextContent('SUNDAY Suya · 2')
    expect(screen.getByText(/1 item has no category at all/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Fix in Printers/ })).toHaveAttribute('href', '/settings/printers')

    expect(screen.queryByText('Ram Skewer')).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Show items' }))
    expect(screen.getByText('Ram Skewer')).toBeInTheDocument()
  })

  it('shows nothing when every item prints somewhere', () => {
    const { container } = renderIt({ items: [] })
    expect(container).toBeEmptyDOMElement()
  })
})
