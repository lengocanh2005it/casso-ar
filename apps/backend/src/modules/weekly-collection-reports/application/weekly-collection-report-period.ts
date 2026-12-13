import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

export const WEEKLY_COLLECTION_REPORT_TIMEZONE = 'Asia/Ho_Chi_Minh';

export interface WeeklyCollectionPeriod {
  weekStart: string;
  weekEnd: string;
  from: Date;
  toExclusive: Date;
}

function addCalendarDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function calendarDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function buildPreviousWeekPeriod(
  now = new Date(),
): WeeklyCollectionPeriod {
  const localDate = formatInTimeZone(
    now,
    WEEKLY_COLLECTION_REPORT_TIMEZONE,
    'yyyy-MM-dd',
  );
  const localWeekday = Number(
    formatInTimeZone(now, WEEKLY_COLLECTION_REPORT_TIMEZONE, 'i'),
  );
  const [year, month, day] = localDate.split('-').map(Number);
  const currentMondayCalendar = addCalendarDays(
    new Date(Date.UTC(year, month - 1, day)),
    -(localWeekday - 1),
  );
  const previousMondayCalendar = addCalendarDays(currentMondayCalendar, -7);
  const weekStart = calendarDateKey(previousMondayCalendar);
  const weekEnd = calendarDateKey(currentMondayCalendar);

  return {
    weekStart,
    weekEnd,
    from: fromZonedTime(
      `${weekStart}T00:00:00`,
      WEEKLY_COLLECTION_REPORT_TIMEZONE,
    ),
    toExclusive: fromZonedTime(
      `${weekEnd}T00:00:00`,
      WEEKLY_COLLECTION_REPORT_TIMEZONE,
    ),
  };
}
