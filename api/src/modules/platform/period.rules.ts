// What the platform admin's period filter means. Worked out here, not in the browser, so every
// figure uses Lagos business days (5am to 5am) whatever time zone the viewer is in.
import { PLATFORM_DATA_START } from '../../common/platform-data';
import { businessDayStart, DAY_MS } from './war-room.rules';

export const PLATFORM_PERIODS = ['current_month', 'last_30_days', 'last_90_days', 'ytd'] as const;
export type PlatformPeriod = (typeof PLATFORM_PERIODS)[number];

export interface TimeWindow {
  start: Date;
  end: Date;
}

export interface PeriodWindows {
  current: TimeWindow;
  /** The same stretch one period earlier. Null when it would begin before operations did. */
  prior: TimeWindow | null;
}

export function parsePeriod(value?: string): PlatformPeriod {
  return PLATFORM_PERIODS.find((period) => period === value) ?? 'current_month';
}

/**
 * The start of the first business day of a month. `month` counts from 0 and may fall outside 0–11,
 * rolling into the neighbouring year. 04:00 UTC is 5am in Lagos.
 */
function monthStart(year: number, month: number): Date {
  return new Date(Date.UTC(year, month, 1, 4));
}

/** The first business day of the week (Sunday) that `now` falls in. */
export function businessWeekStart(now: Date): Date {
  const today = businessDayStart(now);
  return new Date(today.getTime() - today.getUTCDay() * DAY_MS);
}

export function periodWindows(period: PlatformPeriod, now: Date): PeriodWindows {
  const today = businessDayStart(now);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();

  let start: Date;
  let priorStart: Date;
  if (period === 'current_month') {
    start = monthStart(year, month);
    priorStart = monthStart(year, month - 1);
  } else if (period === 'ytd') {
    start = monthStart(year, 0);
    priorStart = monthStart(year - 1, 0);
  } else {
    const days = period === 'last_30_days' ? 30 : 90;
    start = new Date(today.getTime() - (days - 1) * DAY_MS);
    priorStart = new Date(start.getTime() - days * DAY_MS);
  }

  // Compare like with like: as far into the earlier period as we are into this one. Capped, so a
  // shorter previous month doesn't spill into the current one.
  const priorEnd = new Date(Math.min(priorStart.getTime() + (now.getTime() - start.getTime()), start.getTime() - 1));

  return {
    current: { start: start < PLATFORM_DATA_START ? PLATFORM_DATA_START : start, end: now },
    prior: priorStart < PLATFORM_DATA_START ? null : { start: priorStart, end: priorEnd },
  };
}

/** The last `count` months up to this one, oldest first, leaving out any before operations began. */
export function businessMonths(now: Date, count: number): Array<TimeWindow & { label: string }> {
  const today = businessDayStart(now);
  const months: Array<TimeWindow & { label: string }> = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = monthStart(today.getUTCFullYear(), today.getUTCMonth() - i);
    const end = new Date(monthStart(today.getUTCFullYear(), today.getUTCMonth() - i + 1).getTime() - 1);
    if (end < PLATFORM_DATA_START) continue;
    months.push({
      start: start < PLATFORM_DATA_START ? PLATFORM_DATA_START : start,
      end,
      label: start.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
    });
  }
  return months;
}
