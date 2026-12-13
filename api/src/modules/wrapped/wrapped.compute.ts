// The arithmetic behind a diner's "year in review". Pure functions only, so it can be tested
// without a database.
//
// NO MONEY, EVER. Nothing in this file (or in WrappedData) carries a price, an amount or a total.
// The queries that feed it select counts, days, hours and item names only. If a field is not in
// these types it cannot reach the public link, which is the point.

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** A diner needs at least this many separate days at the restaurant to get a review. */
export const MIN_VISITS = 3;

/** "Top X%" is only shown to the regulars it flatters, and only when there are enough to rank. */
export const STANDING_MAX_TOP_PERCENT = 25;
export const STANDING_MIN_CUSTOMERS = 20;

export type TimeSlot = 'breakfast' | 'lunch' | 'afternoon' | 'dinner' | 'late-night';

export interface OrderRow {
  customerId: string;
  /** Trading day in the restaurant's timezone, YYYY-MM-DD (orders before 5am count as the day before). */
  day: string;
  /** Clock hour of the order in the restaurant's timezone, 0-23. */
  hour: number;
}

export interface ItemRow {
  customerId: string;
  name: string;
  quantity: number;
  isFood: boolean;
  isDrink: boolean;
}

export interface NamedQuantity {
  name: string;
  quantity: number;
}

export interface WrappedData {
  year: number;
  firstName: string;
  visits: number;
  /** First trading day in the year, YYYY-MM-DD. */
  firstVisit: string;
  topWeekday: { name: string; visits: number };
  timeSlot: TimeSlot;
  peakHour: number;
  topMeal: NamedQuantity | null;
  topDrink: NamedQuantity | null;
  topItems: NamedQuantity[];
  longestStreakWeeks: number;
  /** Present only when it is flattering: "top 5% of regulars". */
  standing: { topPercent: number } | null;
}

export function slotForHour(hour: number): TimeSlot {
  if (hour >= 5 && hour <= 10) return 'breakfast';
  if (hour >= 11 && hour <= 14) return 'lunch';
  if (hour >= 15 && hour <= 17) return 'afternoon';
  if (hour >= 18 && hour <= 21) return 'dinner';
  return 'late-night';
}

// Honorifics and titles that often sit in front of a saved name ("Mr Tunde Bello").
const TITLES = new Set([
  'mr', 'mrs', 'ms', 'miss', 'mx', 'master', 'dr', 'prof', 'professor', 'sir', 'madam', 'mme',
  'chief', 'alhaji', 'alhaja', 'hajia', 'haji', 'engr', 'eng', 'engineer', 'barr', 'barrister',
  'pastor', 'rev', 'reverend', 'apostle', 'evang', 'imam', 'dr.', 'hon', 'honourable', 'sen',
  'senator', 'amb', 'ambassador', 'col', 'capt', 'major', 'gen', 'lt', 'arch', 'architect',
  'pharm', 'pharmacist', 'comrade', 'otunba', 'oba', 'high',
]);

const stripDots = (word: string) => word.replace(/[.,]+$/g, '').replace(/^[.,]+/g, '');

/**
 * The name to greet someone with: the first word that is not a title.
 * "Mr Tunde Bello" -> "Tunde". When nothing usable is left (only a title, or a title and
 * a single surname-like word) it returns '' and callers fall back to a neutral greeting.
 */
export function firstNameOf(fullName: string): string {
  const words = fullName.trim().split(/\s+/).map(stripDots).filter(Boolean);
  let i = 0;
  while (i < words.length && TITLES.has(words[i].toLowerCase())) i++;
  const rest = words.slice(i);
  if (rest.length === 0) return '';
  // "Mr Bello": a title in front and only one word after it is almost always a surname.
  if (i > 0 && rest.length === 1) return '';
  const first = rest[0];
  return /[\p{L}]/u.test(first) ? first : '';
}

// Days since 1970-01-01 for a YYYY-MM-DD string (UTC, so no daylight-saving drift).
function dayNumber(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

// 1970-01-01 was a Thursday, so shifting by 3 makes weeks start on Monday.
function weekNumber(day: string): number {
  return Math.floor((dayNumber(day) + 3) / 7);
}

export function weekdayOf(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The most weeks in a row that include at least one visit. */
export function longestWeekStreak(days: Iterable<string>): number {
  const weeks = [...new Set([...days].map(weekNumber))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const week of weeks) {
    run = previous !== null && week === previous + 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = week;
  }
  return best;
}

// Highest count wins; ties go to the earlier (or smaller) key so the result never flickers
// between two regenerations of the same data.
function modeOf<K extends string | number>(counts: Map<K, number>): { key: K; count: number } | null {
  let best: { key: K; count: number } | null = null;
  for (const [key, count] of counts) {
    if (!best || count > best.count || (count === best.count && key < best.key)) best = { key, count };
  }
  return best;
}

function bump<K>(map: Map<K, number>, key: K, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

function topByQuantity(items: ItemRow[], keep: (i: ItemRow) => boolean, limit: number): NamedQuantity[] {
  return items
    .filter(keep)
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((i) => ({ name: i.name, quantity: Math.round(i.quantity) }))
    .filter((i) => i.quantity > 0);
}

/** Share of the restaurant's customers that visited more days than this one, as "top X%". */
export function topPercent(visits: number, allVisitCounts: number[]): number {
  const moreOften = allVisitCounts.filter((v) => v > visits).length;
  return Math.max(1, Math.ceil(((moreOften + 1) / allVisitCounts.length) * 100));
}

/**
 * Builds a review for every customer with enough visits. `customerNames` limits who is eligible
 * (inactive or unnamed customers are left out by passing no entry for them).
 */
export function buildWrapped(
  year: number,
  orders: OrderRow[],
  items: ItemRow[],
  customerNames: Map<string, string>,
): Map<string, WrappedData> {
  const ordersByCustomer = new Map<string, OrderRow[]>();
  for (const order of orders) {
    const list = ordersByCustomer.get(order.customerId) ?? [];
    list.push(order);
    ordersByCustomer.set(order.customerId, list);
  }

  const itemsByCustomer = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = itemsByCustomer.get(item.customerId) ?? [];
    list.push(item);
    itemsByCustomer.set(item.customerId, list);
  }

  const visitDays = new Map<string, Set<string>>();
  for (const [customerId, rows] of ordersByCustomer) visitDays.set(customerId, new Set(rows.map((r) => r.day)));
  const allVisitCounts = [...visitDays.values()].map((d) => d.size);

  const result = new Map<string, WrappedData>();
  for (const [customerId, days] of visitDays) {
    const name = customerNames.get(customerId);
    if (!name || days.size < MIN_VISITS) continue;

    const rows = ordersByCustomer.get(customerId)!;
    const sortedDays = [...days].sort();

    // Weekday: how many separate days they came on each weekday.
    const weekdayVisits = new Map<number, number>();
    for (const day of days) bump(weekdayVisits, weekdayOf(day));
    const weekday = modeOf(weekdayVisits)!;

    // Time of day: the clock hour they order at most, and the slot that hour falls in.
    const hourCounts = new Map<number, number>();
    for (const row of rows) bump(hourCounts, row.hour);
    const peak = modeOf(hourCounts)!;

    const customerItems = itemsByCustomer.get(customerId) ?? [];
    const [topMeal] = topByQuantity(customerItems, (i) => i.isFood, 1);
    const [topDrink] = topByQuantity(customerItems, (i) => i.isDrink, 1);

    const percent = allVisitCounts.length >= STANDING_MIN_CUSTOMERS ? topPercent(days.size, allVisitCounts) : null;

    result.set(customerId, {
      year,
      firstName: firstNameOf(name),
      visits: days.size,
      firstVisit: sortedDays[0],
      topWeekday: { name: WEEKDAYS[weekday.key], visits: weekday.count },
      timeSlot: slotForHour(peak.key),
      peakHour: peak.key,
      topMeal: topMeal ?? null,
      topDrink: topDrink ?? null,
      topItems: topByQuantity(customerItems, () => true, 3),
      longestStreakWeeks: longestWeekStreak(days),
      standing: percent !== null && percent <= STANDING_MAX_TOP_PERCENT ? { topPercent: percent } : null,
    });
  }
  return result;
}
