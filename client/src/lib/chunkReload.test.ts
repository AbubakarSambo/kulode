import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const reload = vi.fn()

/** A fresh copy of the module, which is what a reloaded page gets. sessionStorage carries over. */
async function freshPage() {
  vi.resetModules()
  return await import('./chunkReload')
}

describe('reloadForMissingChunk', () => {
  const originalLocation = window.location

  beforeEach(() => {
    sessionStorage.clear()
    reload.mockClear()
    Object.defineProperty(window, 'location', { value: { reload }, writable: true, configurable: true })
  })

  afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true })
    vi.restoreAllMocks()
  })

  it('reloads the first time a part fails to download', async () => {
    const { reloadForMissingChunk } = await freshPage()
    expect(reloadForMissingChunk(1_000_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('counts further failures on the same page as covered by that reload', async () => {
    const { reloadForMissingChunk } = await freshPage()
    reloadForMissingChunk(1_000_000)
    expect(reloadForMissingChunk(1_000_001)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload again if it still fails straight after reloading', async () => {
    ;(await freshPage()).reloadForMissingChunk(1_000_000)
    expect((await freshPage()).reloadForMissingChunk(1_003_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('tries again after a minute, so a later release still gets its reload', async () => {
    ;(await freshPage()).reloadForMissingChunk(1_000_000)
    expect((await freshPage()).reloadForMissingChunk(1_061_000)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('leaves the page alone while the device is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { reloadForMissingChunk } = await freshPage()
    expect(reloadForMissingChunk(1_000_000)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('isChunkLoadError', () => {
  it('recognises how each browser words a failed download', async () => {
    const { isChunkLoadError } = await freshPage()
    for (const message of [
      'Failed to fetch dynamically imported module: https://example.com/assets/Page-abc.js',
      'error loading dynamically imported module',
      'Importing a module script failed.',
      'Unable to preload CSS for /assets/Page-abc.css',
      'Failed to load page component "Page" — chunk loaded but export missing',
    ]) {
      expect(isChunkLoadError(new Error(message))).toBe(true)
    }
    expect(isChunkLoadError(new Error('boom'))).toBe(false)
  })
})
