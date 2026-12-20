import { describe, it, expect, beforeEach } from 'vitest'
import { printsBillsOnThisDevice, setPrintsBillsOnThisDevice } from './localBillPrinting'

describe('printsBillsOnThisDevice', () => {
  beforeEach(() => localStorage.clear())

  it('is off until someone switches it on', () => {
    expect(printsBillsOnThisDevice()).toBe(false)
  })

  it('remembers being switched on, and off again', () => {
    setPrintsBillsOnThisDevice(true)
    expect(printsBillsOnThisDevice()).toBe(true)

    setPrintsBillsOnThisDevice(false)
    expect(printsBillsOnThisDevice()).toBe(false)
  })

  it('stays off when the browser will not let the page use storage', () => {
    const getItem = Storage.prototype.getItem
    Storage.prototype.getItem = () => {
      throw new Error('blocked')
    }
    try {
      expect(printsBillsOnThisDevice()).toBe(false)
    } finally {
      Storage.prototype.getItem = getItem
    }
  })
})
