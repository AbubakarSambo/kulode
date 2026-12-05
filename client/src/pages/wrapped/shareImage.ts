// A picture of one Year in review card, for posting to a WhatsApp status or an Instagram story.
// Drawn straight onto a canvas rather than captured from the page, so it looks the same on every phone
// and carries only what is passed in here: counts, days and dish names. Never money, never a link
// back to the diner's private page.

export type Colors = [string, string]

export interface ShareCard {
  kicker: string
  /** The headline: a dish, a day, a number. */
  big?: string
  /** Small word under a number, e.g. "times". */
  bigNote?: string
  sub?: string
  /** A ranked list instead of a single headline. */
  list?: { name: string; detail: string }[]
}

export const colorsToCss = ([a, b]: Colors) => `linear-gradient(160deg,${a},${b})`

const W = 1080
const H = 1920
const PAD = 96
const FONT = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

type Ctx = CanvasRenderingContext2D

function lines(ctx: Ctx, text: string, maxWidth: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word
    if (line && ctx.measureText(test).width > maxWidth) {
      out.push(line)
      line = word
    } else {
      line = test
    }
  }
  if (line) out.push(line)
  return out
}

// Biggest size that keeps the text inside the width and within maxLines. A single very long word
// shrinks until it fits rather than running off the edge.
function fit(ctx: Ctx, text: string, weight: number, from: number, to: number, maxWidth: number, maxLines: number) {
  for (let size = from; size >= to; size -= 4) {
    ctx.font = `${weight} ${size}px ${FONT}`
    const wrapped = lines(ctx, text, maxWidth)
    if (wrapped.length <= maxLines && wrapped.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, wrapped }
  }
  ctx.font = `${weight} ${to}px ${FONT}`
  return { size: to, wrapped: lines(ctx, text, maxWidth) }
}

function background(ctx: Ctx, [a, b]: Colors) {
  const angle = (160 * Math.PI) / 180
  const dx = Math.sin(angle)
  const dy = -Math.cos(angle)
  const len = Math.abs(W * dx) + Math.abs(H * dy)
  const cx = W / 2
  const cy = H / 2
  const g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2)
  g.addColorStop(0, a)
  g.addColorStop(1, b)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  for (const [x, y, r, color] of [
    [140, 380, 420, 'rgba(255,255,255,0.10)'],
    [W - 80, H - 320, 480, 'rgba(0,0,0,0.14)'],
  ] as const) {
    const blob = ctx.createRadialGradient(x, y, 0, x, y, r)
    blob.addColorStop(0, color)
    blob.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = blob
    ctx.fillRect(0, 0, W, H)
  }
}

export function drawShareCard(ctx: Ctx, card: ShareCard, colors: Colors, restaurant: string, year: number) {
  const inner = W - PAD * 2
  background(ctx, colors)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  // Restaurant name at the top
  const top = fit(ctx, restaurant, 700, 44, 28, inner, 1)
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  ctx.fillText(top.wrapped[0] ?? restaurant, PAD, 150)

  // Measure the middle block first so it can sit in the vertical centre.
  type Row = { text: string; size: number; weight: number; color: string; gap: number }
  const rows: Row[] = []
  const push = (text: string, size: number, weight: number, color: string, gap: number) => rows.push({ text, size, weight, color, gap })

  push(card.kicker.toUpperCase(), 38, 700, 'rgba(255,255,255,0.8)', 0)

  if (card.list) {
    card.list.slice(0, 5).forEach((item, i) => {
      ctx.font = `900 64px ${FONT}`
      const name = fit(ctx, item.name, 900, 64, 40, inner - 120, 2)
      name.wrapped.forEach((l, n) => push(n === 0 ? `${i + 1}|${l}` : `|${l}`, name.size, 900, '#fff', n === 0 ? 70 : 8))
      push(`|${item.detail}`, 38, 500, 'rgba(255,255,255,0.85)', 8)
    })
  } else if (card.big) {
    const numeric = /^[\d,]+$/.test(card.big)
    const big = numeric ? { size: 380, wrapped: [card.big] } : fit(ctx, card.big, 900, 170, 64, inner, 4)
    big.wrapped.forEach((l, n) => push(l, big.size, 900, '#fff', n === 0 ? 60 : big.size * 0.06))
    if (card.bigNote) push(card.bigNote, 150, 900, '#fff', 0)
  }

  if (card.sub) {
    ctx.font = `500 48px ${FONT}`
    lines(ctx, card.sub, inner).forEach((l, n) => push(l, 48, 500, 'rgba(255,255,255,0.92)', n === 0 ? 70 : 14))
  }

  // Heights: each row's line height plus the gap above it.
  const lineHeight = (r: Row) => r.size * 1.05
  const total = rows.reduce((n, r) => n + r.gap + lineHeight(r), 0)
  let y = Math.max(300, (H - total) / 2 - 20)
  for (const r of rows) {
    y += r.gap + lineHeight(r)
    ctx.font = `${r.weight} ${r.size}px ${FONT}`
    ctx.fillStyle = r.color
    if (r === rows[0] && 'letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = '6px'
    else if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'
    if (r.text.includes('|') && card.list) {
      const [num, text] = r.text.split('|')
      if (num) {
        ctx.fillStyle = 'rgba(255,255,255,0.6)'
        ctx.font = `900 96px ${FONT}`
        ctx.fillText(num, PAD, y)
        ctx.fillStyle = r.color
        ctx.font = `${r.weight} ${r.size}px ${FONT}`
      }
      ctx.fillText(text, PAD + 120, y)
    } else {
      ctx.fillText(r.text, PAD, y)
    }
  }
  if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = '0px'

  // Footer
  ctx.textAlign = 'center'
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.font = `500 34px ${FONT}`
  ctx.fillText(`${year} in review`, W / 2, H - 190)
  ctx.fillStyle = 'rgba(255,255,255,0.95)'
  ctx.font = `700 40px ${FONT}`
  ctx.fillText('Powered by TariOne', W / 2, H - 120)
}

/** The card as a PNG file, ready for the phone's share sheet or a download. */
export async function shareCardFile(card: ShareCard, colors: Colors, restaurant: string, year: number, fileName: string): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  drawShareCard(ctx, card, colors, restaurant, year)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not make the picture')
  return new File([blob], fileName, { type: 'image/png' })
}
