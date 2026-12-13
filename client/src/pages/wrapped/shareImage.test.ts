import { describe, it, expect } from 'vitest'
import { drawShareCard } from './shareImage'

// A canvas that only records the words drawn on it.
function recorder() {
  const texts: string[] = []
  const gradient = { addColorStop: () => undefined }
  const ctx = {
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    letterSpacing: '',
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    fillRect: () => undefined,
    measureText: (t: string) => ({ width: t.length * 20 }),
    fillText: (t: string) => void texts.push(t),
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts }
}

describe('drawShareCard', () => {
  it('draws the restaurant, the card and Powered by TariOne', () => {
    const { ctx, texts } = recorder()
    drawShareCard(ctx, { kicker: 'You showed up', big: '12', bigNote: 'times', sub: 'Your first visit was on 9 January.' }, ['#ea580c', '#f59e0b'], 'The Courtyard', 2026)
    expect(texts).toEqual(expect.arrayContaining(['The Courtyard', 'YOU SHOWED UP', '12', 'times', '2026 in review', 'Powered by TariOne']))
  })

  it('draws a ranked list', () => {
    const { ctx, texts } = recorder()
    drawShareCard(ctx, { kicker: 'My top 2', list: [{ name: 'Jollof Rice', detail: '18 orders' }, { name: 'Suya', detail: '4 orders' }] }, ['#d97706', '#b91c1c'], 'The Courtyard', 2026)
    expect(texts).toEqual(expect.arrayContaining(['Jollof Rice', '18 orders', 'Suya', '1', '2']))
  })

  it('never draws a naira sign or a link to the private page', () => {
    const { ctx, texts } = recorder()
    drawShareCard(ctx, { kicker: 'Your signature dish', big: 'Jollof Rice', sub: 'I had it 18 times this year.' }, ['#15803d', '#064e3b'], 'The Courtyard', 2026)
    expect(texts.join(' ')).not.toMatch(/₦|NGN|https?:|\/wrapped\//)
  })

  it('copes with a very long dish name', () => {
    const { ctx, texts } = recorder()
    drawShareCard(ctx, { kicker: 'Your signature dish', big: 'Supercalifragilisticexpialidocious Peppered Goat Meat Platter With Extra Plantain' }, ['#15803d', '#064e3b'], 'The Courtyard', 2026)
    expect(texts.length).toBeGreaterThan(4)
  })
})
