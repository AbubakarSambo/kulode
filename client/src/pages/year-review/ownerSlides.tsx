import { Card, CountUp, type Slide } from '@/pages/wrapped/StoryPlayer'
import { delay, plural } from '@/pages/wrapped/storyKit'
import { formatCompactCurrency, formatCurrency } from '@/lib/utils'
import type { OwnerReview } from '@/api'

// The owner's year in review. Sales are shown on the cards (it is their own business) but are left out
// of the pictures they share unless they switch that on. Names (guests, team) never go into a picture.

const num = (n: number) => n.toLocaleString('en-US')
const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

// "up 23% on last year", or nothing when there is no last year or nothing changed.
export function changeLine(now: number, before: number | undefined, year: number): string | null {
  if (!before || before <= 0) return null
  const pct = Math.round(((now - before) / before) * 100)
  if (pct === 0) return `Same as ${year - 1}`
  return `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% on ${year - 1}`
}

interface Options {
  restaurant: string
  includeSales: boolean
  onClose?: () => void
}

export function buildOwnerSlides(r: OwnerReview, { restaurant, includeSales }: Options): Slide[] {
  const slides: Slide[] = []
  const withSales = (text: string, sales: number) => (includeSales ? `${text} and ${formatCompactCurrency(sales)} in sales` : text)

  slides.push({
    key: 'intro',
    colors: ['#1e1065', '#6d28d9'],
    content: (
      <Card kicker={`${r.year} in review`} sub={r.startedOn ? `Since ${dayLabel(r.startedOn)}, here's how it went.` : "Here's how your year went."}>
        {restaurant}
      </Card>
    ),
  })

  const ordersChange = changeLine(r.totals.orders, r.previous?.orders, r.year)
  slides.push({
    key: 'orders',
    colors: ['#ea580c', '#f59e0b'],
    share: { kicker: 'This year we served', big: num(r.totals.orders), bigNote: plural(r.totals.orders, 'order'), ...(ordersChange ? { sub: ordersChange } : {}) },
    content: (
      <Card kicker="You served" sub={ordersChange}>
        <span className="text-[clamp(4rem,26vw,8rem)]">
          <CountUp value={r.totals.orders} />
        </span>
        <br />
        {plural(r.totals.orders, 'order')}
      </Card>
    ),
  })

  const salesChange = changeLine(r.totals.sales, r.previous?.sales, r.year)
  slides.push({
    key: 'sales',
    colors: ['#15803d', '#064e3b'],
    ...(includeSales ? { share: { kicker: 'Our year in sales', big: formatCompactCurrency(r.totals.sales), ...(salesChange ? { sub: salesChange } : {}) } } : {}),
    content: (
      <Card kicker="You took in" sub={[`About ${formatCurrency(Math.round(r.totals.averageOrder))} an order`, salesChange].filter(Boolean).join('. ')}>
        {formatCompactCurrency(r.totals.sales)}
      </Card>
    ),
  })

  if (r.bestMonth) {
    const m = r.bestMonth
    slides.push({
      key: 'month',
      colors: ['#0369a1', '#2563eb'],
      share: { kicker: 'Our best month', big: m.name, sub: withSales(`${num(m.orders)} orders`, m.sales) },
      content: (
        <Card kicker="Your best month" sub={`${num(m.orders)} ${plural(m.orders, 'order')} and ${formatCompactCurrency(m.sales)} in sales.`}>
          {m.name}
        </Card>
      ),
    })
  }

  if (r.topWeekday) {
    const w = r.topWeekday
    slides.push({
      key: 'weekday',
      colors: ['#7c3aed', '#be185d'],
      share: { kicker: 'Our busiest day', big: `${w.name}s`, ...(r.peakHour !== null ? { sub: `Busiest hour: ${hourLabel(r.peakHour)}` } : {}) },
      content: (
        <Card kicker="Your busiest day" sub={r.peakHour !== null ? `${num(w.orders)} orders landed on ${w.name}s. The rush is around ${hourLabel(r.peakHour)}.` : `${num(w.orders)} orders landed on ${w.name}s.`}>
          {w.name}s
        </Card>
      ),
    })
  }

  if (r.biggestDay) {
    const d = r.biggestDay
    slides.push({
      key: 'bigday',
      colors: ['#be123c', '#7c2d12'],
      share: { kicker: 'Our biggest day', big: dayLabel(d.day), sub: withSales(`${num(d.orders)} ${plural(d.orders, 'order')}`, d.sales) },
      content: (
        <Card kicker="Your biggest day" sub={`${num(d.orders)} ${plural(d.orders, 'order')} and ${formatCompactCurrency(d.sales)} in sales.`}>
          {dayLabel(d.day)}
        </Card>
      ),
    })
  }

  if (r.topMeal) {
    const meal = r.topMeal
    slides.push({
      key: 'meal',
      colors: ['#15803d', '#0f766e'],
      share: { kicker: 'Our most ordered dish', big: meal.name, sub: `Ordered ${num(meal.quantity)} times this year.` },
      content: (
        <Card kicker="Your most ordered dish" sub={`Ordered ${num(meal.quantity)} ${plural(meal.quantity, 'time')} this year.`}>
          {meal.name}
        </Card>
      ),
    })
  }

  if (r.topDrink) {
    const drink = r.topDrink
    slides.push({
      key: 'drink',
      colors: ['#db2777', '#6d28d9'],
      share: { kicker: 'Our most ordered drink', big: drink.name, sub: `${num(drink.quantity)} ${plural(drink.quantity, 'glass', 'glasses')} this year.` },
      content: (
        <Card kicker="Your most ordered drink" sub={`${num(drink.quantity)} ${plural(drink.quantity, 'glass', 'glasses')} this year.`}>
          {drink.name}
        </Card>
      ),
    })
  }

  if (r.topItems.length >= 2) {
    slides.push({
      key: 'top',
      colors: ['#d97706', '#b91c1c'],
      share: { kicker: `Our top ${r.topItems.length}`, list: r.topItems.map((i) => ({ name: i.name, detail: `${num(i.quantity)} ${plural(i.quantity, 'order')}` })) },
      content: (
        <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
          <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
            Your top {r.topItems.length}
          </p>
          <ol className="mt-4 space-y-2">
            {r.topItems.map((item, i) => (
              <li key={item.name} className="wr-rise flex items-baseline gap-4" style={delay(350 + i * 300)}>
                <span className="text-4xl font-black text-white/60">{i + 1}</span>
                <span>
                  <span className="line-clamp-2 break-words text-2xl font-black leading-tight">{item.name}</span>
                  <span className="text-base font-medium text-white/85">
                    {num(item.quantity)} {plural(item.quantity, 'order')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    })
  }

  if (r.riser) {
    const up = r.riser
    slides.push({
      key: 'riser',
      colors: ['#0f766e', '#155e75'],
      share: { kicker: 'Our rising star', big: up.name, sub: `Ordered ${num(up.to)} times, up from ${num(up.from)} last year.` },
      content: (
        <Card kicker="Your rising star" sub={`Ordered ${num(up.to)} times, up from ${num(up.from)} last year.`}>
          {up.name}
        </Card>
      ),
    })
  }

  if (r.customers.regulars > 0) {
    const c = r.customers
    slides.push({
      key: 'guests',
      colors: ['#a16207', '#c2410c'],
      share: { kicker: 'Our regulars', big: num(c.regulars), bigNote: plural(c.regulars, 'regular'), ...(c.newThisYear > 0 ? { sub: `${num(c.newThisYear)} new ${plural(c.newThisYear, 'guest')} joined us this year.` } : {}) },
      content: (
        <Card
          kicker="Your regulars"
          sub={`${num(c.newThisYear)} new ${plural(c.newThisYear, 'guest')} this year. A regular is someone who came on 3 or more days.`}
        >
          <span className="text-[clamp(4rem,26vw,8rem)]">
            <CountUp value={c.regulars} />
          </span>
          <br />
          {plural(c.regulars, 'regular')}
        </Card>
      ),
    })
  }

  // Names of guests and staff are for the owner's eyes: these two cards have no share picture.
  if (r.customers.topRegulars.length > 0) {
    slides.push({
      key: 'topguests',
      colors: ['#4338ca', '#7e22ce'],
      content: (
        <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
          <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
            Your most loyal guests
          </p>
          <ol className="mt-4 space-y-2">
            {r.customers.topRegulars.map((g, i) => (
              <li key={g.name} className="wr-rise flex items-baseline gap-4" style={delay(350 + i * 350)}>
                <span className="text-4xl font-black text-white/60">{i + 1}</span>
                <span>
                  <span className="line-clamp-2 break-words text-2xl font-black leading-tight">{g.name}</span>
                  <span className="text-base font-medium text-white/85">
                    {g.visits} {plural(g.visits, 'visit')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    })
  }

  if (r.team.length > 0) {
    slides.push({
      key: 'team',
      colors: ['#0e7490', '#1d4ed8'],
      content: (
        <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
          <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
            Your team
          </p>
          <p className="wr-rise mt-2 text-lg text-white/85" style={delay(250)}>
            Most orders taken
          </p>
          <ol className="mt-4 space-y-2">
            {r.team.map((t, i) => (
              <li key={t.name + i} className="wr-rise flex items-baseline gap-4" style={delay(450 + i * 350)}>
                <span className="text-4xl font-black text-white/60">{i + 1}</span>
                <span>
                  <span className="line-clamp-2 break-words text-2xl font-black leading-tight">{t.name}</span>
                  <span className="text-base font-medium text-white/85">
                    {num(t.orders)} {plural(t.orders, 'order')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ),
    })
  }

  slides.push({
    key: 'outro',
    colors: ['#4c1d95', '#be185d'],
    content: ({ replay }) => (
      <div className="flex h-full flex-col justify-center px-8 pb-28 pt-16 text-white">
        <p className="wr-rise text-sm font-semibold uppercase tracking-[0.2em] text-white/80" style={delay(100)}>
          Thank you
        </p>
        <p className="wr-pop mt-4 text-[clamp(2.25rem,11vw,4rem)] font-black leading-[0.98]" style={delay(350)}>
          Here&apos;s to {r.year + 1}
        </p>
        <p className="wr-rise mt-5 text-lg text-white/90" style={delay(700)}>
          Well done, {restaurant}.
        </p>
        <div className="wr-rise mt-10" style={delay(1000)}>
          <button type="button" onClick={replay} className="rounded-full border border-white/50 px-6 py-3.5 text-base font-semibold text-white active:scale-95">
            Watch again
          </button>
        </div>
      </div>
    ),
  })

  return slides
}
