const KEY = 'print-bills-on-this-device'

/**
 * Whether this one browser/computer has been told to print bills in its own print window, no
 * matter how Settings > Printers is set up. It lives in this browser's localStorage on purpose:
 * the setting belongs to the computer in front of you (the one with a printer plugged into it),
 * not to the restaurant, so switching it on at the outside till leaves every other device alone.
 */
export function printsBillsOnThisDevice(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    // Storage can be blocked (private windows, locked-down kiosks) — fall back to the normal route.
    return false
  }
}

export function setPrintsBillsOnThisDevice(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    // Nothing to do — the next read reports "off", which is the safe default.
  }
}
