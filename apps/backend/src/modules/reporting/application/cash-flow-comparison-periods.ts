import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import type { ReceiptComparisonPeriods } from './cash-flow-comparison.repository.port';

export const RECEIPT_TIMEZONE = 'Asia/Ho_Chi_Minh';
const DAY_MS = 86_400_000;
const FIELDS = ['from', 'to', 'compareFrom', 'compareTo'];

function invalid(message: string): never {
  throw new AppError(ErrorCode.VALIDATION_ERROR, message);
}

function localMidnight(date: string): Date {
  return fromZonedTime(`${date}T00:00:00`, RECEIPT_TIMEZONE);
}

function calendarDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return invalid('Ngày so sánh phải có định dạng YYYY-MM-DD.');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return invalid('Ngày so sánh không hợp lệ.');
  }
  return value;
}

function shiftDay(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function dayCount(from: string, to: string): number {
  return (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS +
    1
  );
}

export function resolveReceiptComparisonPeriods(
  input: unknown,
  now: Date
): ReceiptComparisonPeriods {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return invalid('Tham số so sánh phải là một đối tượng.');
  }
  const args = input as Record<string, unknown>;
  if (Object.keys(args).some((key) => !FIELDS.includes(key))) {
    return invalid('Tham số so sánh không được hỗ trợ.');
  }
  const today = formatInTimeZone(now, RECEIPT_TIMEZONE, 'yyyy-MM-dd');
  const [year, month, day] = today.split('-').map(Number);
  const clock = formatInTimeZone(now, RECEIPT_TIMEZONE, 'HH:mm:ss.SSS');
  const horizonStart = new Date(Date.UTC(year, month - 6, 1))
    .toISOString()
    .slice(0, 10);
  if (Object.keys(args).length === 0) {
    const previousKey = new Date(Date.UTC(year, month - 2, 1))
      .toISOString()
      .slice(0, 7);
    const previousDay = Math.min(
      day,
      new Date(Date.UTC(year, month - 1, 0)).getUTCDate()
    );
    return {
      current: {
        from: localMidnight(`${today.slice(0, 7)}-01`),
        toExclusive: now
      },
      previous: {
        from: localMidnight(`${previousKey}-01`),
        toExclusive: fromZonedTime(
          `${previousKey}-${String(previousDay).padStart(2, '0')}T${clock}`,
          RECEIPT_TIMEZONE
        )
      }
    };
  }
  const from = calendarDate(args.from);
  const to = calendarDate(args.to);
  const length = dayCount(from, to);
  if (length < 1) return invalid('Ngày bắt đầu phải không sau ngày kết thúc.');
  const hasComparison = 'compareFrom' in args || 'compareTo' in args;
  const compareFrom = hasComparison
    ? calendarDate(args.compareFrom)
    : shiftDay(from, -length);
  const compareTo = hasComparison
    ? calendarDate(args.compareTo)
    : shiftDay(from, -1);
  if (dayCount(compareFrom, compareTo) !== length) {
    return invalid('Hai kỳ tùy chọn phải có cùng số ngày.');
  }
  if (!(to < compareFrom || compareTo < from)) {
    return invalid('Hai kỳ so sánh không được chồng lấn.');
  }
  if (
    [from, to, compareFrom, compareTo].some(
      (date) => date < horizonStart || date > today
    )
  ) {
    return invalid(
      `Cả hai kỳ phải nằm trong ${horizonStart} đến ${today}, không có ngày tương lai.`
    );
  }
  const partial = to === today || compareTo === today;
  const end = (date: string) =>
    partial
      ? fromZonedTime(`${date}T${clock}`, RECEIPT_TIMEZONE)
      : localMidnight(shiftDay(date, 1));
  return {
    current: { from: localMidnight(from), toExclusive: end(to) },
    previous: { from: localMidnight(compareFrom), toExclusive: end(compareTo) }
  };
}
