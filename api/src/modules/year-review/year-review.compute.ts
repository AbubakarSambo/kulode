// The owner's own year in review. Unlike the diner version, money is allowed here: it is the owner's
// business and the page is behind sign-in. Pure functions only; the queries live in YearReviewService.

import { WEEKDAYS, weekdayOf } from '../wrapped/wrapped.compute';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** Fewer closed orders than this in the year and there is no story worth telling yet. */
export const MIN_ORDERS = 30;
/** A rising dish needs at least this many orders last year, so "from 1 to 3" is not a headline. */
export const MIN_RISER_BASE = 10;
/** A regular is someone who came on at least this many separate days. */
export const REGULAR_MIN_VISITS = 3;

export interface DayRow {
  /** Trading day, YYYY-MM-DD in the restaurant's own time zone. */
  day: string;
  orders: number;
  sales: number;
}
export interface HourRow { hour: number; orders: number }
export interface ItemRow { name: string; quantity: number; isFood: boolean; isDrink: boolean }
export interface CustomerRow { name: string; visits: number; firstEverDay: string }
export interface StaffRow { name: string; orders: number }

export interface OwnerReviewInput {
  year: number;
  /** Rows for the year, and for the year before (empty when the restaurant is newer). */
  days: DayRow[];
  previousDays: DayRow[];
  hours: HourRow[];
  items: ItemRow[];
  previousItems: ItemRow[];
  customers: CustomerRow[];
  staff: StaffRow[];
  /** The restaurant's very first closed order, whatever the year (YYYY-MM-DD), or null. */
  firstOrderDay: string | null;
}

export interface OwnerReview {
  year: number;
  /** Set when the restaurant started trading part-way through the year, so it reads "since March". */
  startedOn: string | null;
  totals: { orders: number; sales: number; averageOrder: number };
  /** Last year's totals, when there was a last year. */
  previous: { orders: number; sales: number } | null;
  bestMonth: { month: number; name: string; orders: number; sales: number } | null;
  topWeekday: { name: string; orders: number } | null;
  peakHour: number | null;
  biggestDay: { day: string; orders: number; sales: number } | null;
  topMeal: { name: string; quantity: number } | null;
  topDrink: { name: string; quantity: number } | null;
  topItems: { name: string; quantity: number }[];
  riser: { name: string; from: number; to: number } | null;
  customers: { identified: number; newThisYear: number; regulars: number; topRegulars: { name: string; visits: number }[] };
  team: { name: string; orders: number }[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function top<T>(rows: T[], by: (row: T) => number, tie: (row: T) => string): T | null {
  let best: T | null = null;
  for (const row of rows) {
    if (!best || by(row) > by(best) || (by(row) === by(best) && tie(row) < tie(best))) best = row;
  }
  return best;
}

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function buildOwnerReview(input: OwnerReviewInput): OwnerReview | null {
  const { year, days } = input;
  const orders = days.reduce((n, d) => n + d.orders, 0);
  if (orders < MIN_ORDERS) return null;
  const sales = round2(days.reduce((n, d) => n + d.sales, 0));

  // Month and weekday come from the trading day itself, so they agree with what the owner sees in reports.
  const byMonth = new Map<number, { orders: number; sales: number }>();
  const byWeekday = new Map<number, number>();
  for (const d of days) {
    const month = Number(d.day.slice(5, 7));
    const m = byMonth.get(month) ?? { orders: 0, sales: 0 };
    m.orders += d.orders;
    m.sales += d.sales;
    byMonth.set(month, m);
    const wd = weekdayOf(d.day);
    byWeekday.set(wd, (byWeekday.get(wd) ?? 0) + d.orders);
  }
  const bestMonthRow = top([...byMonth.entries()], ([, v]) => v.sales, ([k]) => String(k).padStart(2, '0'));
  const topWeekdayRow = top([...byWeekday.entries()], ([, n]) => n, ([k]) => String(k));
  const peakHourRow = top(input.hours, (h) => h.orders, (h) => String(h.hour).padStart(2, '0'));
  const biggestDayRow = top(days, (d) => d.sales, (d) => d.day);

  const bestFirst = (a: ItemRow, b: ItemRow) => b.quantity - a.quantity || a.name.localeCompare(b.name);
  const items = [...input.items].sort(bestFirst);
  const meal = items.find((i) => i.isFood) ?? null;
  const drink = items.find((i) => i.isDrink) ?? null;

  // The dish that gained the most orders on last year. Only when there was a last year.
  const before = new Map(input.previousItems.map((i) => [i.name, i.quantity]));
  let riser: OwnerReview['riser'] = null;
  if (input.previousItems.length > 0) {
    for (const i of items) {
      const from = before.get(i.name) ?? 0;
      if (from < MIN_RISER_BASE || i.quantity <= from) continue;
      const gain = i.quantity - from;
      if (!riser || gain > riser.to - riser.from) riser = { name: i.name, from, to: i.quantity };
    }
  }

  const regulars = input.customers.filter((c) => c.visits >= REGULAR_MIN_VISITS);
  const yearStart = `${year}-01-01`;
  const topRegulars = [...regulars]
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name))
    .slice(0, 3)
    .map((c) => ({ name: c.name, visits: c.visits }));

  // Someone whose first-ever order is in this year is new this year.
  const newThisYear = input.customers.filter((c) => c.firstEverDay >= yearStart).length;

  const first = input.firstOrderDay;
  const startedOn = first && first.startsWith(String(year)) && first > `${year}-01-14` ? first : null;

  const prevOrders = input.previousDays.reduce((n, d) => n + d.orders, 0);
  const previous = prevOrders > 0 ? { orders: prevOrders, sales: round2(input.previousDays.reduce((n, d) => n + d.sales, 0)) } : null;

  return {
    year,
    startedOn,
    totals: { orders, sales, averageOrder: round2(sales / orders) },
    previous,
    bestMonth: bestMonthRow ? { month: bestMonthRow[0], name: MONTHS[bestMonthRow[0] - 1], orders: bestMonthRow[1].orders, sales: round2(bestMonthRow[1].sales) } : null,
    topWeekday: topWeekdayRow ? { name: WEEKDAYS[topWeekdayRow[0]], orders: topWeekdayRow[1] } : null,
    peakHour: peakHourRow ? peakHourRow.hour : null,
    biggestDay: biggestDayRow ? { day: biggestDayRow.day, orders: biggestDayRow.orders, sales: round2(biggestDayRow.sales) } : null,
    topMeal: meal ? { name: meal.name, quantity: meal.quantity } : null,
    topDrink: drink ? { name: drink.name, quantity: drink.quantity } : null,
    topItems: items.slice(0, 5).map((i) => ({ name: i.name, quantity: i.quantity })),
    riser,
    customers: { identified: input.customers.length, newThisYear, regulars: regulars.length, topRegulars },
    team: [...input.staff]
      .filter((s) => s.orders > 0 && s.name.trim())
      .sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name))
      .slice(0, 3)
      .map((s) => ({ name: firstNameOf(s.name), orders: s.orders })),
  };
}
