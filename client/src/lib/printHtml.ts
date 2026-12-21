/** Prints an HTML document through the browser's print dialog, using a hidden iframe. */
export function printHtml(html: string) {
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.top = '-10000px'
  iframe.style.left = '-10000px'
  document.body.appendChild(iframe)

  let removed = false
  const cleanup = () => {
    // Give the browser's print dialog time to actually open before the iframe disappears from
    // under it — removing immediately after print() can cancel the job in some browsers. Guarded
    // against running twice since both `afterprint` and the fallback timeout call this.
    setTimeout(() => {
      if (removed || !iframe.parentNode) return
      removed = true
      document.body.removeChild(iframe)
    }, 1000)
  }

  const doc = iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    return
  }
  doc.open()
  doc.write(html)
  doc.close()

  iframe.contentWindow?.addEventListener('afterprint', cleanup)
  // Not every browser fires `afterprint` inside an iframe reliably — this is the fallback.
  setTimeout(() => {
    iframe.contentWindow?.focus()
    iframe.contentWindow?.print()
  }, 100)
  setTimeout(cleanup, 5000)
}
