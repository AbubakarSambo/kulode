import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { publicWrappedApi, type PublicWrapped } from '@/api'
import { toast } from 'sonner'
import { useAuthStore } from '@/stores/auth'
import { WrappedStoryPage } from './WrappedStoryPage'
import { shareCardFile } from './shareImage'

vi.mock('@/api', () => ({ publicWrappedApi: { get: vi.fn(), event: vi.fn() } }))
vi.mock('./shareImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./shareImage')>()),
  shareCardFile: vi.fn(async () => new File(['x'], 'card.png', { type: 'image/png' })),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const data = (overrides: Partial<PublicWrapped> = {}): PublicWrapped => ({
  restaurant: { name: 'The Courtyard', logo: null },
  year: 2026,
  firstName: 'Ada',
  visits: 12,
  firstVisit: '2026-01-09',
  topWeekday: { name: 'Friday', visits: 7 },
  timeSlot: 'dinner',
  peakHour: 20,
  topMeal: { name: 'Jollof Rice', quantity: 18 },
  topDrink: { name: 'Chapman', quantity: 9 },
  topItems: [
    { name: 'Jollof Rice', quantity: 18 },
    { name: 'Chapman', quantity: 9 },
    { name: 'Suya', quantity: 4 },
  ],
  longestStreakWeeks: 4,
  standing: { topPercent: 5 },
  ...overrides,
})

function renderPage(token = 'tok') {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[`/wrapped/${token}`]}>
        <Routes>
          <Route path="/wrapped/:token" element={<WrappedStoryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// Steps through every card with the arrow key, returning the text of each.
async function readAllCards() {
  const cards: string[] = []
  const region = await screen.findByRole('region')
  for (let i = 0; i < 20; i++) {
    cards.push(region.querySelector('[aria-live]')!.textContent ?? '')
    if (screen.queryByText('Share my year')) break
    fireEvent.keyDown(window, { key: 'ArrowRight' })
  }
  return cards
}

describe('WrappedStoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Reduced motion: numbers appear at once instead of counting up
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never
    vi.mocked(publicWrappedApi.get).mockResolvedValue(data())
    vi.mocked(publicWrappedApi.event).mockResolvedValue(undefined)
    useAuthStore.setState({ isAuthenticated: false })
  })

  it('opens on the intro for the diner at the restaurant', async () => {
    renderPage()
    expect(await screen.findByText('Your year at The Courtyard')).toBeInTheDocument()
    expect(publicWrappedApi.get).toHaveBeenCalledWith('tok')
  })

  it('greets neutrally when there is no first name', async () => {
    vi.mocked(publicWrappedApi.get).mockResolvedValue(data({ firstName: '' }))
    renderPage()
    expect(await screen.findByText('A look back at your year with us.')).toBeInTheDocument()
    const cards = await readAllCards()
    expect(cards.join(' ')).toContain('Thank you')
    expect(cards.join(' ')).not.toMatch(/Thank you,/)
    expect(document.title).toBe('Your 2026 at The Courtyard')
  })

  it('walks through every card in order', async () => {
    renderPage()
    const cards = await readAllCards()
    const all = cards.join(' | ')
    expect(all).toContain('12')
    expect(all).toContain('times')
    expect(all).toContain('Fridays')
    expect(all).toContain('Dinner date')
    expect(all).toContain('around 8pm')
    expect(all).toContain('Jollof Rice')
    expect(all).toContain('Chapman')
    expect(all).toContain('Suya')
    expect(all).toContain('4weeks')
    expect(all).toContain('Top 5%')
    expect(all).toContain('See you in 2027')
  })

  it('never shows money on any card', async () => {
    renderPage()
    const cards = await readAllCards()
    for (const card of cards) expect(card).not.toMatch(/₦|naira|\bspent\b|\bspend\b|\bpaid\b|\btotal\b/i)
  })

  it('skips cards it has nothing for', async () => {
    vi.mocked(publicWrappedApi.get).mockResolvedValue(data({ topDrink: null, standing: null, longestStreakWeeks: 1, topItems: [] }))
    renderPage()
    const all = (await readAllCards()).join(' | ')
    expect(all).not.toContain('go-to drink')
    expect(all).not.toContain('Among our regulars')
    expect(all).not.toContain('Your streak')
    expect(all).toContain('signature dish')
  })

  it('says it once about a single visit', async () => {
    vi.mocked(publicWrappedApi.get).mockResolvedValue(data({ visits: 1 }))
    renderPage()
    expect((await readAllCards()).join(' | ')).toMatch(/1\s*time(?!s)/)
  })

  it('can go back a card', async () => {
    renderPage()
    await screen.findByText('Your year at The Courtyard')
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.queryByText('Your year at The Courtyard')).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(screen.getByText('Your year at The Courtyard')).toBeInTheDocument()
  })

  it('shares the link from the last card', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    renderPage()
    await readAllCards()
    fireEvent.click(screen.getByText('Share my year'))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'My 2026 at The Courtyard' }))
  })

  it('credits TariOne on the first card, with a link that keeps the diner\'s address private', async () => {
    renderPage()
    await screen.findByText('Your year at The Courtyard')
    const link = screen.getByText('Powered by TariOne')
    expect(link).toHaveAttribute('href', 'https://tarione.com')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
  })

  it('tapping the TariOne link does not move the story', async () => {
    renderPage()
    await readAllCards()
    const link = screen.getByText('Powered by TariOne')
    fireEvent.pointerDown(link)
    fireEvent.pointerUp(link)
    expect(screen.getByText('Share my year')).toBeInTheDocument()
  })

  describe('sharing a single card', () => {
    const shareButton = () => screen.queryByLabelText('Share this card as a picture')

    it('has a share button on content cards but not on the intro or the thank-you card', async () => {
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      expect(shareButton()).not.toBeInTheDocument()
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      expect(shareButton()).toBeInTheDocument()
      await readAllCards()
      expect(shareButton()).not.toBeInTheDocument()
    })

    it('says Powered by TariOne on every card', async () => {
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      for (let i = 0; i < 20; i++) {
        expect(screen.getByText('Powered by TariOne')).toBeInTheDocument()
        if (screen.queryByText('Share my year')) break
        fireEvent.keyDown(window, { key: 'ArrowRight' })
      }
    })

    it('shares the picture through the share sheet and reports which card', async () => {
      const share = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
      Object.defineProperty(navigator, 'share', { value: share, configurable: true })
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      fireEvent.keyDown(window, { key: 'ArrowRight' }) // visits
      fireEvent.click(shareButton()!)
      await waitFor(() => expect(share).toHaveBeenCalled())
      expect(share.mock.calls[0][0].files).toHaveLength(1)
      const spec = vi.mocked(shareCardFile).mock.calls[0][0]
      expect(spec.big).toBe('12')
      expect(publicWrappedApi.event).toHaveBeenCalledWith('tok', 'card_share', undefined, 'visits')
    })

    it('saves the picture when the phone cannot share files', async () => {
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
      URL.createObjectURL = vi.fn(() => 'blob:x')
      URL.revokeObjectURL = vi.fn()
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.click(shareButton()!)
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Picture saved'))
    })

    it('does not count a signed-in preview', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
      Object.defineProperty(navigator, 'share', { value: vi.fn().mockResolvedValue(undefined), configurable: true })
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.click(shareButton()!)
      await waitFor(() => expect(shareCardFile).toHaveBeenCalled())
      expect(publicWrappedApi.event).not.toHaveBeenCalled()
    })
  })

  describe('usage signals', () => {
    const calls = () => vi.mocked(publicWrappedApi.event).mock.calls.map(([, type, card]) => (card === undefined ? type : `${type}:${card}`))

    it('says nothing on the first card, so a link preview is not counted as a view', async () => {
      renderPage()
      await screen.findByText('Your year at The Courtyard')
      expect(publicWrappedApi.event).not.toHaveBeenCalled()
    })

    it('reports each new furthest card once, with the link token and nothing else', async () => {
      renderPage('tok')
      await screen.findByText('Your year at The Courtyard')
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.keyDown(window, { key: 'ArrowLeft' })
      fireEvent.keyDown(window, { key: 'ArrowRight' }) // back to card 3: not a new furthest
      expect(calls()).toEqual(['card:1', 'card:2'])
      expect(vi.mocked(publicWrappedApi.event).mock.calls.every(([t]) => t === 'tok')).toBe(true)
    })

    it('reports finishing once, on the last card', async () => {
      renderPage()
      await readAllCards()
      expect(calls().filter((c) => c === 'finish')).toHaveLength(1)
      expect(calls()[calls().length - 1]).toBe('finish')
    })

    it('reports share, replay and the TariOne tap', async () => {
      Object.defineProperty(navigator, 'share', { value: vi.fn().mockResolvedValue(undefined), configurable: true })
      renderPage()
      await readAllCards()
      fireEvent.click(screen.getByText('Share my year'))
      fireEvent.click(screen.getByText('Powered by TariOne'))
      fireEvent.click(screen.getByText('Watch again'))
      expect(calls()).toEqual(expect.arrayContaining(['share', 'brand', 'replay']))
    })

    it('does not count a signed-in person (the owner previewing)', async () => {
      useAuthStore.setState({ isAuthenticated: true })
      renderPage()
      await readAllCards()
      expect(publicWrappedApi.event).not.toHaveBeenCalled()
    })

    it('never breaks the story if the signal fails', async () => {
      vi.mocked(publicWrappedApi.event).mockRejectedValue(new Error('offline'))
      renderPage()
      const cards = await readAllCards()
      expect(cards.join(' ')).toContain('See you in 2027')
    })

    it('sends no name or amount, only a type and a card number', async () => {
      renderPage()
      await readAllCards()
      for (const args of vi.mocked(publicWrappedApi.event).mock.calls) {
        expect(args).toHaveLength(3)
        expect(JSON.stringify(args)).not.toMatch(/Ada|Courtyard|₦|spent/i)
      }
    })
  })

  it('watch again goes back to the start', async () => {
    renderPage()
    await readAllCards()
    fireEvent.click(screen.getByText('Watch again'))
    expect(screen.getByText('Your year at The Courtyard')).toBeInTheDocument()
  })

  it('keeps the page out of search results', async () => {
    renderPage()
    await screen.findByText('Your year at The Courtyard')
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex')
  })

  it('shows a plain message when the link is off or wrong', async () => {
    vi.mocked(publicWrappedApi.get).mockRejectedValue(new Error('404'))
    renderPage('bad')
    expect(await screen.findByText("This link isn't available")).toBeInTheDocument()
  })
})
