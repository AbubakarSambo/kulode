// What to do when part of the app fails to download: usually a new release replaced the files an
// open tab still points at, which one reload fixes, and sometimes the connection, which it doesn't.

const LAST_RELOAD_KEY = 'chunk-reload-at'
/** At most one automatic reload in this long. A file that still fails after it gets an error screen. */
export const RELOAD_COOLDOWN_MS = 60_000

let reloading = false

/**
 * Reloads the page to fetch the missing part, unless that was already tried in the last minute.
 * True when a reload is on its way, so the caller should not report a failure.
 *
 * The time is kept in sessionStorage because it has to survive the reload: forgetting it on each
 * start left devices reloading every few seconds for as long as the file kept failing.
 */
export function reloadForMissingChunk(now: number = Date.now()): boolean {
  if (reloading) return true
  // Reloading while offline would swap the app for the browser's own "no internet" page.
  if (navigator.onLine === false) return false
  try {
    const last = Number(sessionStorage.getItem(LAST_RELOAD_KEY))
    if (last && now - last < RELOAD_COOLDOWN_MS) return false
    sessionStorage.setItem(LAST_RELOAD_KEY, String(now))
  } catch {
    // No way to remember having tried, so don't risk a loop.
    return false
  }
  reloading = true
  window.location.reload()
  return true
}

// Each browser words a failed import differently; the last is ours, from lazyPage.
const CHUNK_ERRORS =
  /dynamically imported module|importing a module script failed|unable to preload css|chunk loaded but export missing/i

export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERRORS.test(error.message)
}
