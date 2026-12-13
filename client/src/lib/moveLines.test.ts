import { describe, expect, it } from 'vitest'
import { moveLines } from './moveLines'

const items = [
  { id: 'water', quantity: '2' },
  { id: 'rice', quantity: '2' },
]

describe('moveLines', () => {
  it('sends the chosen count of each ticked line, and all of it by default', () => {
    expect(moveLines(items, new Set(['water', 'rice']), { water: 1 })).toEqual([
      { itemId: 'water', quantity: 1 },
      { itemId: 'rice', quantity: 2 },
    ])
  })

  it('never asks for more than the line now holds', () => {
    expect(moveLines([{ id: 'water', quantity: '1' }], new Set(['water']), { water: 2 })).toEqual([
      { itemId: 'water', quantity: 1 },
    ])
  })

  it('drops a ticked line that is no longer on the order', () => {
    expect(moveLines(items, new Set(['gone', 'rice']), {})).toEqual([{ itemId: 'rice', quantity: 2 }])
  })
})
