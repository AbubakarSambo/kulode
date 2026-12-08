import { useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { publicWrappedApi } from '@/api'
import { useAuthStore } from '@/stores/auth'
import type { PublicWrapped, WrappedEventType, WrappedTimeSlot } from '@/api'
import { Card, CountUp, type Slide } from './StoryPlayer'
import { delay, plural } from './storyKit'
import { StoryPlayer } from './StoryPlayer'
import type { Colors } from './shareImage'

// A diner's year in review: full-screen cards that advance on their own, tap to move, hold to pause.
// There is no money on any card, by design; the page is only ever given counts, days and dish names.

const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

const pageTitle = (d: PublicWrapped) =>
  `${d.firstName ? `${d.firstName}'s ` : 'Your '}${d.year} at ${d.restaurant.name}`

const SLOT_COPY: Record<WrappedTimeSlot, { title: string; line: string; colors: Colors }> = {
  breakfast: { title: 'Early bird', line: 'You like to start the day with us', colors: ['#f59e0b', '#ea580c'] },
  lunch: { title: 'Lunch regular', line: 'Midday is your moment', colors: ['#16a34a', '#0f766e'] },
  afternoon: { title: 'Afternoon treat', line: 'You know the quiet hours are the best ones', colors: ['#ec4899', '#9333ea'] },
  dinner: { title: 'Dinner date', line: 'Evenings are when you show up', colors: ['#be123c', '#7c2d12'] },
  'late-night': { title: 'Night owl', line: 'You do your best eating after dark', colors: ['#1e1b4b', '#4338ca'] },
}

interface SlideActions {
  onShare: () => void
}

function buildSlides(d: PublicWrapped, { onShare }: SlideActions): Slide[] {
  const slides: Slide[] = []
  const restaurant = d.restaurant.name

  slides.push({
    key: 'intro',
    colors: ['#1e1065', '#6d28d9'],
    content: (
      <Card kicker={`${d.year} wrapped`} sub={d.firstName ? `A look back at your year with us, ${d.firstName}.` : 'A look back at your year with us.'}>
        Your year at {restaurant}
      </Card>
    ),
  })

  slides.push({
    key: 'visits',
    colors: ['#ea580c', '#f59e0b'],
    share: { kicker: 'You showed up', big: String(d.visits), bigNote: plural(d.visits, 'time'), sub: `Your first visit this year was on ${dayLabel(d.firstVisit)}.` },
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
    colors: ['#0369a1', '#2563eb'],
    share: { kicker: 'Your day', big: `${d.topWeekday.name}s`, sub: `You came on ${d.topWeekday.visits} ${plural(d.topWeekday.visits, d.topWeekday.name)}. Hard to beat.` },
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
    colors: slot.colors,
    share: { kicker: 'Your hour', big: slot.title, sub: `${slot.line}. Most of your orders landed around ${hourLabel(d.peakHour)}.` },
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
      colors: ['#15803d', '#064e3b'],
      share: { kicker: 'Your signature dish', big: meal.name, sub: `I had it ${meal.quantity} ${plural(meal.quantity, 'time')} this year.` },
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
      colors: ['#db2777', '#6d28d9'],
      share: { kicker: 'My go-to drink', big: drink.name, sub: `${drink.quantity} ${plural(drink.quantity, 'glass', 'glasses')}. Cheers to that.` },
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
      colors: ['#d97706', '#b91c1c'],
      share: { kicker: `My top ${d.topItems.length}`, list: d.topItems.map((i) => ({ name: i.name, detail: `${i.quantity} ${plural(i.quantity, 'order')}` })) },
      content: (
        <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
          <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
            Your top {d.topItems.length}
          </p>
          <ol className="mt-4 space-y-2">
            {d.topItems.map((item, i) => (
              <li key={item.name} className="wr-rise flex items-baseline gap-4" style={delay(350 + i * 350)}>
                <span className="text-4xl font-black text-white/60">{i + 1}</span>
                <span>
                  <span className="line-clamp-2 break-words text-2xl font-black leading-tight">{item.name}</span>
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
      colors: ['#0f766e', '#155e75'],
      share: { kicker: 'My streak', big: String(d.longestStreakWeeks), bigNote: 'weeks', sub: 'Weeks in a row I made it.' },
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
      colors: ['#a16207', '#c2410c'],
      share: { kicker: `Among ${restaurant} regulars`, big: `Top ${d.standing.topPercent}%` },
      content: (
        <Card kicker="Among our regulars" sub={`Out of everyone who dines with ${restaurant}, you're near the front.`}>
          Top {d.standing.topPercent}%
        </Card>
      ),
    })
  }

  slides.push({
    key: 'outro',
    colors: ['#4c1d95', '#be185d'],
    content: ({ replay }) => (
      <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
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
          <button type="button" onClick={replay} className="rounded-full border border-white/50 px-6 py-3.5 text-base font-semibold text-white active:scale-95">
            Watch again
          </button>
        </div>
      </div>
    ),
  })

  return slides
}

function Story({ data, token }: { data: PublicWrapped; token: string }) {
  // A signed-in person (the owner previewing a diner's link) is not a diner: don't count them.
  const isSignedIn = useAuthStore((s) => s.isAuthenticated)

  // Counts only: which card, finished, shared. Fire and forget, so it can never slow or break the story.
  const signal = useCallback(
    (type: WrappedEventType, card?: number, cardKey?: string) => {
      if (isSignedIn) return
      ;(cardKey ? publicWrappedApi.event(token, type, card, cardKey) : publicWrappedApi.event(token, type, card)).catch(() => undefined)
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

  const slides = buildSlides(data, { onShare })

  return (
    <StoryPlayer
      slides={slides}
      title={pageTitle(data)}
      restaurant={data.restaurant}
      year={data.year}
      onCard={(index) => signal('card', index)}
      onFinish={() => signal('finish')}
      onReplay={() => signal('replay')}
      onBrandClick={() => signal('brand')}
      onCardShared={(key) => signal('card_share', undefined, key)}
    />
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
