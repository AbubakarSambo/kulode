import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { colorsToCss, shareCardFile, type Colors, type ShareCard } from './shareImage'
import { SLIDE_MS, STYLES, delay, prefersReducedMotion } from './storyKit'

// The full-screen, auto-advancing card story used by both the diner's year in review (public link) and
// the owner's (signed in). Tap to move, hold to pause, arrow keys and space work too. It knows nothing
// about what the cards say: the caller hands in the slides and hears about what the viewer does.

function useCountUp(target: number, durationMs = 1300) {
  const [value, setValue] = useState(() => (prefersReducedMotion() ? target : 0))
  useEffect(() => {
    if (prefersReducedMotion()) return
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs)
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))))
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs])
  return value
}

export function CountUp({ value }: { value: number }) {
  return <>{useCountUp(value).toLocaleString('en-US')}</>
}

export function Card({ kicker, children, sub }: { kicker: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-center px-8 pb-32 text-white">
      <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
        {kicker}
      </p>
      <div className="wr-pop mt-4 break-words text-[clamp(2.5rem,13vw,4.75rem)] font-black leading-[0.95]" style={delay(350)}>
        {children}
      </div>
      {sub && (
        <p className="wr-rise mt-6 text-xl font-medium text-white/90" style={delay(750)}>
          {sub}
        </p>
      )}
    </div>
  )
}

export interface Slide {
  key: string
  colors: Colors
  /** A function when the card has a button that needs to control the story (e.g. "Watch again"). */
  content: ReactNode | ((controls: { replay: () => void }) => ReactNode)
  /** What the "share this card" picture shows. Cards without one can't be shared. */
  share?: ShareCard
}

export interface StoryHandlers {
  /** A card reached for the first time (index 0 is not reported: see below). */
  onCard?: (index: number) => void
  onFinish?: () => void
  onReplay?: () => void
  onBrandClick?: () => void
  /** A picture of this card was shared. */
  onCardShared?: (key: string) => void
}

interface StoryPlayerProps extends StoryHandlers {
  slides: Slide[]
  /** Tab title and accessible name. */
  title: string
  restaurant: { name: string; logo?: string | null }
  year: number
  /** Shows a close button (the owner's version opens over the app). */
  onClose?: () => void
}

export function StoryPlayer({ slides, title, restaurant, year, onClose, onCard, onFinish, onReplay, onBrandClick, onCardShared }: StoryPlayerProps) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [sharing, setSharing] = useState(false)
  const pressedAt = useRef(0)
  const furthestSent = useRef(0)
  const finishSent = useRef(false)

  const last = slides.length - 1
  const slide = slides[Math.min(index, last)]
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, last)), [last])
  const previous = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])
  const replay = useCallback(() => {
    onReplay?.()
    setIndex(0)
  }, [onReplay])

  // Share one card as a picture: the phone's share sheet where there is one, otherwise a download.
  const onShareCard = useCallback(async () => {
    if (!slide.share || sharing) return
    setSharing(true)
    setPaused(true)
    try {
      const fileName = `${restaurant.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${year}-${slide.key}.png`
      const file = await shareCardFile(slide.share, slide.colors, restaurant.name, year, fileName)
      onCardShared?.(slide.key)
      const text = `${restaurant.name}, ${year} in review`
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: text, text })
      } else {
        const href = URL.createObjectURL(file)
        const a = document.createElement('a')
        a.href = href
        a.download = file.name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(href), 10_000)
        toast.success('Picture saved')
      }
    } catch (e) {
      // Closing the share sheet is not an error; anything else is worth telling them.
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast.error('Could not make the picture. Try again.')
    } finally {
      setSharing(false)
      setPaused(false)
    }
  }, [slide, sharing, restaurant.name, year, onCardShared])

  // Each new furthest card is reported once. The first card is not: a link preview fetched on its own
  // would count as a view, so "opened" starts at the second card.
  useEffect(() => {
    if (index >= 1 && index > furthestSent.current) {
      furthestSent.current = index
      onCard?.(index)
    }
    if (index === last && !finishSent.current) {
      finishSent.current = true
      onFinish?.()
    }
  }, [index, last, onCard, onFinish])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next()
      else if (e.key === 'ArrowLeft') previous()
      else if (e.key === ' ') {
        e.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, previous])

  // Keep it out of search results and give the tab a real name.
  useEffect(() => {
    const previousTitle = document.title
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    document.title = title
    return () => {
      document.title = previousTitle
      meta.remove()
    }
  }, [title])

  const press = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a')) return
    pressedAt.current = Date.now()
    setPaused(true)
  }
  const release = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a')) return
    setPaused(false)
    if (e.type !== 'pointerup' || Date.now() - pressedAt.current > 300) return
    const frame = e.currentTarget.getBoundingClientRect()
    if (e.clientX - frame.left < frame.width / 3) previous()
    else next()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950">
      <style>{STYLES}</style>
      <div
        className="relative h-full w-full max-w-[460px] touch-manipulation select-none overflow-hidden sm:h-[min(100%,860px)] sm:rounded-3xl"
        style={{ background: colorsToCss(slide.colors), transition: 'background 0.6s' }}
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={(e) => e.buttons && release(e)}
        role="region"
        aria-roledescription="story"
        aria-label={title}
      >
        <div className="wr-drift pointer-events-none absolute -left-20 top-10 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div className="wr-drift pointer-events-none absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-black/15 blur-3xl" style={{ animationDelay: '-4s' }} />

        <div className="absolute inset-x-0 top-0 z-10 flex gap-1.5 px-3 pt-3" aria-hidden="true">
          {slides.map((s, i) => (
            <div key={s.key} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
              <div
                key={i === index ? `active-${index}` : s.key}
                className="h-full origin-left bg-white"
                style={
                  i < index || (i === index && i === last)
                    ? { transform: 'scaleX(1)' }
                    : i === index
                      ? { animation: `wr-progress ${SLIDE_MS}ms linear forwards`, animationPlayState: paused ? 'paused' : 'running' }
                      : { transform: 'scaleX(0)' }
                }
                onAnimationEnd={i === index ? next : undefined}
              />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-7 z-10 flex items-center gap-2 px-4 text-white/90">
          {restaurant.logo && <img src={restaurant.logo} alt="" className="h-7 w-7 rounded-full object-cover" />}
          <span className="truncate text-sm font-semibold">{restaurant.name}</span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/25 text-white active:scale-90"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </div>

        <div key={slide.key} className="relative h-full" aria-live="polite">
          {typeof slide.content === 'function' ? slide.content({ replay }) : slide.content}
        </div>

        {/* The layer itself ignores taps, so tapping beside the buttons still moves the story. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-1">
          {slide.share && (
            <button
              type="button"
              onClick={onShareCard}
              disabled={sharing}
              aria-label="Share this card as a picture"
              className="pointer-events-auto flex items-center gap-2 rounded-full bg-white px-8 py-3 text-base font-bold text-neutral-900 shadow-lg active:scale-95 disabled:opacity-60"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 002 2h10a2 2 0 002-2v-5" />
              </svg>
              Share
            </button>
          )}
          {/* On every card. No referrer: a diner's page address is their private key, so it is never passed on. */}
          <a
            href="https://tarione.com"
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            onClick={() => onBrandClick?.()}
            className="pointer-events-auto px-3 py-2 text-2xl font-bold text-white underline-offset-4 hover:underline"
          >
            Powered by TariOne
          </a>
        </div>
      </div>
    </div>
  )
}
