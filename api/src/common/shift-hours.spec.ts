import { applyShiftHours, businessDateFor, dateAtTime, periodDates, shiftHoursOf, toCalendarDate } from './shift-hours';
import { minuteOfDayInZone } from './zoned-date';

// Lagos is UTC+1 all year, so a Lagos wall-clock time is one hour later than the same UTC time.
// These hold whatever timezone the test process itself runs in.
const lagos = (startTime: string, endTime: string) => shiftHoursOf({ shiftStartTime: startTime, shiftEndTime: endTime, timezone: 'Africa/Lagos' });

describe('shift hours in the organization timezone', () => {
  it('starts a midnight-to-midnight Lagos day at 23:00 UTC the evening before', () => {
    const { startDate, endDate } = applyShiftHours('2026-12-12', '2026-12-12', lagos('00:00', '23:59'));
    expect(startDate.toISOString()).toBe('2026-12-11T23:00:00.000Z');
    expect(endDate.toISOString()).toBe('2026-12-12T22:59:59.999Z');
  });

  it('runs an overnight shift into the next Lagos morning', () => {
    const { startDate, endDate } = applyShiftHours('2026-12-12', '2026-12-12', lagos('05:00', '05:00'));
    expect(startDate.toISOString()).toBe('2026-12-12T04:00:00.000Z');
    expect(endDate.toISOString()).toBe('2026-12-13T04:00:59.999Z');
  });

  it('covers every day of a multi-day range', () => {
    const { startDate, endDate } = applyShiftHours('2026-12-01', '2026-12-31', lagos('06:00', '02:00'));
    expect(startDate.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(endDate.toISOString()).toBe('2027-01-01T01:00:59.999Z');
  });

  it('reads only the date from a full ISO string', () => {
    const { startDate } = applyShiftHours('2026-12-12T00:00:00.000Z', '2026-12-12', lagos('00:00', '23:59'));
    expect(startDate.toISOString()).toBe('2026-12-11T23:00:00.000Z');
  });

  it('puts an explicit time of day on the Lagos clock', () => {
    expect(dateAtTime('2026-12-12', '14:00', 'Africa/Lagos').toISOString()).toBe('2026-12-12T13:00:00.000Z');
    expect(dateAtTime('2026-12-12', '14:00', 'Africa/Lagos', true).toISOString()).toBe('2026-12-12T13:00:59.999Z');
  });

  it('honours an organization in another timezone', () => {
    const { startDate } = applyShiftHours('2026-12-12', '2026-12-12', shiftHoursOf({ shiftStartTime: '00:00', timezone: 'Africa/Nairobi' }));
    expect(startDate.toISOString()).toBe('2026-12-11T21:00:00.000Z');
  });

  it('falls back to Lagos and a midnight day when the organization has nothing set', () => {
    expect(shiftHoursOf(null)).toEqual({ shiftStartTime: '00:00', shiftEndTime: '23:59', timezone: 'Africa/Lagos' });
    expect(shiftHoursOf({ shiftStartTime: '06:00', shiftEndTime: null, timezone: null })).toEqual({
      shiftStartTime: '06:00',
      shiftEndTime: '23:59',
      timezone: 'Africa/Lagos',
    });
  });
});

describe('businessDateFor', () => {
  it('is already the new Lagos day at 00:30 Lagos, while UTC is still on the old one', () => {
    // 23:30 UTC on the 11th is 00:30 on the 12th in Lagos: the bug this fixes counted it as the 11th.
    expect(businessDateFor(new Date('2026-12-11T23:30:00Z'), lagos('00:00', '23:59'))).toBe('2026-12-12');
  });

  it('keeps the small hours on the night before under a 05:00 start', () => {
    expect(businessDateFor(new Date('2026-12-12T03:30:00Z'), lagos('05:00', '05:00'))).toBe('2026-12-11'); // 04:30 Lagos
    expect(businessDateFor(new Date('2026-12-12T04:00:00Z'), lagos('05:00', '05:00'))).toBe('2026-12-12'); // 05:00 Lagos
  });
});

describe('periodDates', () => {
  const today = '2026-12-12'; // a Saturday

  it.each([
    ['TODAY', '2026-12-12', '2026-12-12'],
    ['YESTERDAY', '2026-12-11', '2026-12-11'],
    ['LAST_WEEK', '2026-11-29', '2026-12-05'],
    ['THIS_MONTH', '2026-12-01', '2026-12-12'],
    ['LAST_MONTH', '2026-11-01', '2026-11-30'],
    ['THIS_QUARTER', '2026-10-01', '2026-12-12'],
    ['LAST_QUARTER', '2026-07-01', '2026-09-30'],
    ['THIS_YEAR', '2026-01-01', '2026-12-12'],
    ['LAST_YEAR', '2025-01-01', '2025-12-31'],
    [undefined, '2026-12-01', '2026-12-12'],
  ])('%s covers %s to %s', (period, from, to) => {
    expect(periodDates(period, today)).toEqual({ from, to });
  });

  it('rolls last quarter and last month back across the new year', () => {
    expect(periodDates('LAST_QUARTER', '2027-02-03')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodDates('LAST_MONTH', '2027-01-15')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('takes the picked dates for CUSTOM, whatever the server timezone', () => {
    expect(periodDates('CUSTOM', today, { startDate: new Date('2026-12-01'), endDate: new Date('2026-12-03') })).toEqual({
      from: '2026-12-01',
      to: '2026-12-03',
    });
    expect(periodDates('CUSTOM', today)).toEqual({ from: today, to: today });
    expect(periodDates('CUSTOM', today, { customStart: 'month' })).toEqual({ from: '2026-12-01', to: today });
  });

  it('reads a picker date as the date that was picked', () => {
    expect(toCalendarDate(new Date('2026-12-01'))).toBe('2026-12-01');
  });
});

describe('minuteOfDayInZone', () => {
  it('gives the Lagos wall-clock minute of a UTC instant', () => {
    expect(minuteOfDayInZone(new Date('2026-12-12T11:30:00Z'), 'Africa/Lagos')).toBe(12 * 60 + 30);
    expect(minuteOfDayInZone(new Date('2026-12-12T23:15:00Z'), 'Africa/Lagos')).toBe(15);
  });
});
