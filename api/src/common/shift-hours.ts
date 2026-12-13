// An org's "shift hours" define what a restaurant considers one business day (e.g. a bar open
// 6pm-2am wants a report on "last night" to include sales made after midnight). Reports/dashboards
// that bucket by calendar day should re-anchor their day boundaries onto these hours instead of
// literal midnight-to-midnight, via the helpers below.
//
// Everything here works in the ORGANIZATION'S timezone, never the server's: production runs on
// UTC while restaurants live in Lagos time, so "06:00" must mean 6am where the restaurant is.
// Calendar dates are 'YYYY-MM-DD' strings and only become instants at the edges, here.

import { addDaysToDate, todayInZone, zonedDateTime } from './zoned-date';

export const DEFAULT_TIMEZONE = 'Africa/Lagos';

export interface ShiftHours {
  shiftStartTime: string; // "HH:mm", 24-hour
  shiftEndTime: string; // "HH:mm", 24-hour
  timezone: string; // IANA name, the organization's own
}

export const DEFAULT_SHIFT_HOURS: ShiftHours = { shiftStartTime: '00:00', shiftEndTime: '23:59', timezone: DEFAULT_TIMEZONE };

/** The organization fields shiftHoursOf needs: spread into a Prisma `select`. */
export const SHIFT_HOURS_SELECT = { shiftStartTime: true, shiftEndTime: true, timezone: true } as const;

/** An organization's shift hours, with the defaults filling anything missing. */
export function shiftHoursOf(
  org: { shiftStartTime?: string | null; shiftEndTime?: string | null; timezone?: string | null } | null | undefined,
): ShiftHours {
  return {
    shiftStartTime: org?.shiftStartTime || DEFAULT_SHIFT_HOURS.shiftStartTime,
    shiftEndTime: org?.shiftEndTime || DEFAULT_SHIFT_HOURS.shiftEndTime,
    timezone: org?.timezone || DEFAULT_TIMEZONE,
  };
}

/**
 * The 'YYYY-MM-DD' a date picker meant. A bare date string parses to UTC midnight, so the UTC
 * date is the one that was picked, whatever timezone the server runs in.
 */
export function toCalendarDate(value: Date | string): string {
  return typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10);
}

function parseTime(time: string): { hours: number; minutes: number } {
  const [hours, minutes] = time.split(':').map(Number);
  return { hours, minutes };
}

/**
 * The given calendar date at an explicit "HH:mm" time in the timezone — for reports that let a
 * user pick their own time-of-day bounds instead of the org's shift hours. `endOfMinute` rounds up
 * to :59.999, matching how shiftEndFor treats an inclusive end time.
 */
export function dateAtTime(date: string, time: string, timeZone: string, endOfMinute = false): Date {
  const { hours, minutes } = parseTime(time);
  // Only the date part counts: callers may pass a full ISO string that validated as a date.
  return zonedDateTime(date.slice(0, 10), hours, minutes, endOfMinute ? 59 : 0, endOfMinute ? 999 : 0, timeZone);
}

// A shift "crosses midnight" whenever its end time is at or before its start time on the clock
// (e.g. 18:00 -> 02:00). A same-day shift (06:00 -> 18:00) never satisfies this.
function isOvernightShift(shift: ShiftHours): boolean {
  const start = parseTime(shift.shiftStartTime);
  const end = parseTime(shift.shiftEndTime);
  return end.hours * 60 + end.minutes <= start.hours * 60 + start.minutes;
}

/** The shift-start instant for the business day anchored on the given calendar date. */
export function shiftStartFor(date: string, shift: ShiftHours): Date {
  return dateAtTime(date, shift.shiftStartTime, shift.timezone);
}

/**
 * The shift-end instant for the business day anchored on the given calendar date — rolls into
 * the next calendar day when the shift crosses midnight.
 */
export function shiftEndFor(date: string, shift: ShiftHours): Date {
  const day = date.slice(0, 10);
  const endDate = isOvernightShift(shift) ? addDaysToDate(day, 1) : day;
  return dateAtTime(endDate, shift.shiftEndTime, shift.timezone, true);
}

/**
 * The calendar date ('YYYY-MM-DD') that the given instant belongs to under the org's shift hours —
 * e.g. with a 06:00 shift start, 5am still belongs to yesterday's business day, not today's, since
 * today's shift hasn't started yet.
 */
export function businessDateFor(now: Date, shift: ShiftHours): string {
  const today = todayInZone(shift.timezone, now);
  return now < shiftStartFor(today, shift) ? addDaysToDate(today, -1) : today;
}

/**
 * Turns a range of calendar dates into instants on the org's shift hours: the first day's
 * shift start to the last day's shift end.
 */
export function applyShiftHours(startDate: string, endDate: string, shift: ShiftHours): { startDate: Date; endDate: Date } {
  return {
    startDate: shiftStartFor(startDate, shift),
    endDate: shiftEndFor(endDate, shift),
  };
}

// 'YYYY-MM-DD' for a year, zero-based month and day; day 0 is the last day of the month before.
const ymd = (year: number, month0: number, day: number) => new Date(Date.UTC(year, month0, day)).toISOString().slice(0, 10);

/**
 * The calendar dates a named report period covers, counted from `today` (a business date).
 * Weeks start on Sunday. Periods that include today end today. `customStart` is the start used
 * when CUSTOM comes without one.
 */
export function periodDates(
  period: string | undefined,
  today: string,
  custom: { startDate?: Date | string; endDate?: Date | string; customStart?: 'today' | 'month' } = {},
): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number);
  const month0 = m - 1;
  switch (period) {
    case 'TODAY':
      return { from: today, to: today };
    case 'YESTERDAY': {
      const yesterday = addDaysToDate(today, -1);
      return { from: yesterday, to: yesterday };
    }
    case 'LAST_WEEK': {
      const weekday = new Date(Date.UTC(y, month0, d)).getUTCDay();
      const startOfThisWeek = addDaysToDate(today, -weekday);
      return { from: addDaysToDate(startOfThisWeek, -7), to: addDaysToDate(startOfThisWeek, -1) };
    }
    case 'LAST_MONTH':
      return { from: ymd(y, month0 - 1, 1), to: ymd(y, month0, 0) };
    case 'THIS_QUARTER':
      return { from: ymd(y, Math.floor(month0 / 3) * 3, 1), to: today };
    case 'LAST_QUARTER': {
      const quarterStart0 = Math.floor(month0 / 3) * 3 - 3;
      return { from: ymd(y, quarterStart0, 1), to: ymd(y, quarterStart0 + 3, 0) };
    }
    case 'THIS_YEAR':
      return { from: ymd(y, 0, 1), to: today };
    case 'LAST_YEAR':
      return { from: ymd(y - 1, 0, 1), to: ymd(y - 1, 11, 31) };
    case 'CUSTOM': {
      const fallbackStart = custom.customStart === 'month' ? ymd(y, month0, 1) : today;
      return {
        from: custom.startDate ? toCalendarDate(custom.startDate) : fallbackStart,
        to: custom.endDate ? toCalendarDate(custom.endDate) : today,
      };
    }
    case 'THIS_MONTH':
    default:
      return { from: ymd(y, month0, 1), to: today };
  }
}
