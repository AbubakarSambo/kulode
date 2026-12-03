import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { publicWrappedApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import type { PublicWrapped, WrappedEventType, WrappedTimeSlot } from '@/api'

// A diner's year in review: full-screen cards that advance on their own, tap to move, hold to pause.
// There is no money on any card, by design; the page is only ever given counts, days and dish names.

const SLIDE_MS = 5500

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

const pageTitle = (d: PublicWrapped) =>
  `${d.firstName ? `${d.firstName}'s ` : 'Your '}${d.year} at ${d.restaurant.name}`

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)

const SLOT_COPY: Record<WrappedTimeSlot, { title: string; line: string; bg: string }> = {
  breakfast: { title: 'Early bird', line: 'You like to start the day with us', bg: 'linear-gradient(160deg,#f59e0b,#ea580c)' },
  lunch: { title: 'Lunch regular', line: 'Midday is your moment', bg: 'linear-gradient(160deg,#16a34a,#0f766e)' },
  afternoon: { title: 'Afternoon treat', line: 'You know the quiet hours are the best ones', bg: 'linear-gradient(160deg,#ec4899,#9333ea)' },
  dinner: { title: 'Dinner date', line: 'Evenings are when you show up', bg: 'linear-gradient(160deg,#be123c,#7c2d12)' },
  'late-night': { title: 'Night owl', line: 'You do your best eating after dark', bg: 'linear-gradient(160deg,#1e1b4b,#4338ca)' },
}

const STYLES = `
@keyframes wr-progress { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes wr-rise { from { opacity: 0; transform: translateY(28px) scale(.97) } to { opacity: 1; transform: none } }
@keyframes wr-pop { 0% { opacity: 0; transform: scale(.55) } 70% { transform: scale(1.06) } 100% { opacity: 1; transform: scale(1) } }
@keyframes wr-drift { 0%,100% { transform: translate(0,0) } 50% { transform: translate(28px,-36px) } }
.wr-rise { animation: wr-rise .7s cubic-bezier(.2,.8,.2,1) both }
.wr-pop { animation: wr-pop .8s cubic-bezier(.2,.9,.3,1.1) both }
.wr-drift { animation: wr-drift 9s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .wr-rise, .wr-pop, .wr-drift { animation: none } }
`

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

function CountUp({ value }: { value: number }) {
  return <>{useCountUp(value)}</>
}

const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` })

function Card({ kicker, children, sub }: { kicker: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-center px-8 pb-16 text-white">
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

interface Slide {
  key: string
  bg: string
  content: ReactNode
}

interface SlideActions {
  onShare: () => void
  onReplay: () => void
  onBrandClick: () => void
}

function buildSlides(d: PublicWrapped, { onShare, onReplay, onBrandClick }: SlideActions): Slide[] {
  const slides: Slide[] = []
  const restaurant = d.restaurant.name

  slides.push({
    key: 'intro',
    bg: 'linear-gradient(160deg,#1e1065,#6d28d9)',
    content: (
      <Card kicker={`${d.year} wrapped`} sub={d.firstName ? `A look back at your year with us, ${d.firstName}.` : 'A look back at your year with us.'}>
        Your year at {restaurant}
      </Card>
    ),
  })

  slides.push({
    key: 'visits',
    bg: 'linear-gradient(160deg,#ea580c,#f59e0b)',
    content: (
      <Card kicker="You showed up" sub={`Your first visit this year was on ${dayLabel(d.firstVisit)}.`}>
        <span className="text-[clamp(5rem,32vw,10rem)]">
          <CountUp value={d.visits} />
        </span>
        <br />
        {plural(d.visits, 'time')}
      </Card>
    ),
  })

  slides.push({
    key: 'weekday',
    bg: 'linear-gradient(160deg,#0369a1,#2563eb)',
    content: (
      <Card
        kicker="Your day"
        sub={`You came on ${d.topWeekday.visits} ${plural(d.topWeekday.visits, d.topWeekday.name)}. Hard to beat.`}
      >
        {d.topWeekday.name}s
      </Card>
    ),
  })

  const slot = SLOT_COPY[d.timeSlot]
  slides.push({
    key: 'time',
    bg: slot.bg,
    content: (
      <Card kicker="Your hour" sub={`${slot.line}. Most of your orders landed around ${hourLabel(d.peakHour)}.`}>
        {slot.title}
      </Card>
    ),
  })

  if (d.topMeal) {
    const meal = d.topMeal
    slides.push({
      key: 'meal',
      bg: 'linear-gradient(160deg,#15803d,#064e3b)',
      content: (
        <Card kicker="Your signature dish" sub={`You had it ${meal.quantity} ${plural(meal.quantity, 'time')} this year.`}>
          {meal.name}
        </Card>
      ),
    })
  }

  if (d.topDrink) {
    const drink = d.topDrink
    slides.push({
      key: 'drink',
      bg: 'linear-gradient(160deg,#db2777,#6d28d9)',
      content: (
        <Card kicker="Your go-to drink" sub={`${drink.quantity} ${plural(drink.quantity, 'glass', 'glasses')}. Cheers to that.`}>
          {drink.name}
        </Card>
      ),
    })
  }

  if (d.topItems.length >= 2) {
    slides.push({
      key: 'top',
      bg: 'linear-gradient(160deg,#d97706,#b91c1c)',
      content: (
        <div className="flex h-full flex-col justify-center px-8 pb-16 text-white">
          <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
            Your top {d.topItems.length}
          </p>
          <ol className="mt-6 space-y-5">
            {d.topItems.map((item, i) => (
              <li key={item.name} className="wr-rise flex items-baseline gap-4" style={delay(350 + i * 350)}>
                <span className="text-5xl font-black text-white/60">{i + 1}</span>
                <span>
                  <span className="block break-words text-3xl font-black leading-tight">{item.name}</span>
                  <span className="text-base font-medium text-white/85">
                    {item.quantity} {plural(item.quantity, 'order')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    })
  }

  if (d.longestStreakWeeks >= 2) {
    slides.push({
      key: 'streak',
      bg: 'linear-gradient(160deg,#0f766e,#155e75)',
      content: (
        <Card kicker="Your streak" sub="Weeks in a row you made it to us.">
          <span className="text-[clamp(5rem,32vw,10rem)]">
            <CountUp value={d.longestStreakWeeks} />
          </span>
          <br />
          weeks
        </Card>
      ),
    })
  }

  if (d.standing) {
    slides.push({
      key: 'standing',
      bg: 'linear-gradient(160deg,#a16207,#c2410c)',
      content: (
        <Card kicker="Among our regulars" sub={`Out of everyone who dines with ${restaurant}, you're near the front.`}>
          Top {d.standing.topPercent}%
        </Card>
      ),
    })
  }

  slides.push({
    key: 'outro',
    bg: 'linear-gradient(160deg,#4c1d95,#be185d)',
    content: (
      <div className="flex h-full flex-col justify-center px-8 pb-12 text-white">
        <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
          {d.firstName ? `Thank you, ${d.firstName}` : 'Thank you'}
        </p>
        <p className="wr-pop mt-4 text-[clamp(2.25rem,11vw,4rem)] font-black leading-[0.98]" style={delay(350)}>
          See you in {d.year + 1}
        </p>
        <p className="wr-rise mt-5 text-lg text-white/90" style={delay(700)}>
          From everyone at {restaurant}.
        </p>
        <div className="wr-rise mt-10 flex flex-col gap-3" style={delay(1000)}>
          <button type="button" onClick={onShare} className="rounded-full bg-white px-6 py-3.5 text-base font-bold text-purple-900 shadow-lg active:scale-95">
            Share my year
          </button>
          <button type="button" onClick={onReplay} className="rounded-full border border-white/50 px-6 py-3.5 text-base font-semibold text-white active:scale-95">
            Watch again
          </button>
        </div>
        {/* No referrer: this page's address is the diner's private key, so it is never passed on. */}
        <a
          href="https://tarione.com"
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          onClick={onBrandClick}
          className="wr-rise mt-8 self-center text-sm font-medium text-white/70 underline-offset-4 hover:text-white hover:underline"
          style={delay(1300)}
        >
          Powered by TariOne
        </a>
      </div>
    ),
  })

  return slides
}

function Story({ data, token }: { data: PublicWrapped; token: string }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const pressedAt = useRef(0)
  const furthestSent = useRef(0)
  const finishSent = useRef(false)
  // A signed-in person (the owner previewing a diner's link) is not a diner: don't count them.
  const isSignedIn = useAuthStore((s) => s.isAuthenticated)

  // Counts only: which card, finished, shared. Fire and forget, so it can never slow or break the story.
  const signal = useCallback(
    (type: WrappedEventType, card?: number) => {
      if (isSignedIn) return
      publicWrappedApi.event(token, type, card).catch(() => undefined)
    },
    [token, isSignedIn],
  )

  const onShare = useCallback(async () => {
    signal('share')
    const url = window.location.href
    const text = `My ${data.year} at ${data.restaurant.name}`
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: text, text, url })
      } else {
        await navigator.clipboard.writeText(url)
        toast.success('Link copied')
      }
    } catch {
      // Closing the share sheet is not an error.
    }
  }, [data, signal])

  const slides = buildSlides(data, {
    onShare,
    onReplay: () => {
      signal('replay')
      setIndex(0)
    },
    onBrandClick: () => signal('brand'),
  })
  const last = slides.length - 1
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, last)), [last])
  const previous = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), [])

  // Each new furthest card is reported once. The first card is not: a link preview fetched on its own
  // would count as a view, so "opened" starts at the second card.
  useEffect(() => {
    if (index >= 1 && index > furthestSent.current) {
      furthestSent.current = index
      signal('card', index)
    }
    if (index === last && !finishSent.current) {
      finishSent.current = true
      signal('finish')
    }
  }, [index, last, signal])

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

  // The link is private to one diner: keep it out of search results and give the tab a real name.
  useEffect(() => {
    const previousTitle = document.title
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    document.title = pageTitle(data)
    return () => {
      document.title = previousTitle
      meta.remove()
    }
  }, [data])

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

  const slide = slides[index]

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-neutral-950">
      <style>{STYLES}</style>
      <div
        className="relative h-full w-full max-w-[460px] touch-manipulation select-none overflow-hidden sm:h-[min(100%,860px)] sm:rounded-3xl"
        style={{ background: slide.bg, transition: 'background 0.6s' }}
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={(e) => e.buttons && release(e)}
        role="region"
        aria-roledescription="story"
        aria-label={pageTitle(data)}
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
          {data.restaurant.logo && <img src={data.restaurant.logo} alt="" className="h-7 w-7 rounded-full object-cover" />}
          <span className="truncate text-sm font-semibold">{data.restaurant.name}</span>
        </div>

        <div key={slide.key} className="relative h-full" aria-live="polite">
          {slide.content}
        </div>
      </div>
    </div>
  )
}

export function WrappedStoryPage() {
  const { token } = useParams<{ token: string }>()
  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-wrapped', token],
    queryFn: () => publicWrappedApi.get(token ?? ''),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  })

  if (isLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-neutral-950">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/70 border-t-transparent" aria-label="Loading" />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="fixed inset-0 flex flex-col items-center justify-center gap-2 bg-neutral-950 px-8 text-center text-white">
        <p className="text-2xl font-black">This link isn't available</p>
        <p className="text-white/70">It may have been switched off. Ask the restaurant for a new one.</p>
      </div>
    )
  }

  return <Story data={data} token={token ?? ''} />
}
