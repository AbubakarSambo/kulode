// Calendar-day maths in an organization's own timezone. A phone-collection period is "8–30 Nov"
// as the restaurant lives it, not as UTC sees it, so dates stay 'YYYY-MM-DD' strings and are only
// turned into instants at the edges, here.

/** Today's date ('YYYY-MM-DD') in the given IANA timezone. */
export function todayInZone(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function offsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant / 1000) * 1000;
}

/** The instant at which the given local date starts (00:00:00) in the timezone. */
export function startOfZonedDay(date: string, timeZone: string): Date {
  return zonedDateTime(date, 0, 0, 0, 0, timeZone);
}

/** The instant of a local date and wall-clock time ('YYYY-MM-DD', hours, minutes…) in the timezone. */
export function zonedDateTime(
  date: string,
  hours: number,
  minutes: number,
  seconds: number,
  ms: number,
  timeZone: string,
): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hours, minutes, seconds, ms);
  // Two passes so a time that straddles a DST change still lands on the local wall-clock time.
  const first = guess - offsetMs(guess, timeZone);
  return new Date(guess - offsetMs(first, timeZone));
}

/** Minutes past local midnight of an instant in the timezone (0–1439). */
export function minuteOfDayInZone(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(instant);
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return p.hour * 60 + p.minute;
}

/** 'YYYY-MM-DD' moved by a whole number of days. */
export function addDaysToDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The first instant AFTER the given local date ends — use as an exclusive upper bound. */
export function startOfNextZonedDay(date: string, timeZone: string): Date {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return startOfZonedDay(next, timeZone);
}
