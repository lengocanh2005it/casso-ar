import { Inject, Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import {
  CASH_FLOW_COMPARISON_REPOSITORY,
  type ICashFlowComparisonRepository,
  type ReceiptAmounts,
  type ReceiptPeriod
} from './cash-flow-comparison.repository.port';
import {
  RECEIPT_TIMEZONE,
  resolveReceiptComparisonPeriods
} from './cash-flow-comparison-periods';

export interface ReceiptMovement extends ReceiptAmounts {
  delta: string;
}

function unavailable(): never {
  throw new AppError(
    ErrorCode.INTERNAL_SERVER_ERROR,
    'Không xác định được từ dữ liệu hiện có.'
  );
}

function movement(amounts: ReceiptAmounts): ReceiptMovement {
  if (
    !/^\d+$/.test(amounts.currentAmount) ||
    !/^\d+$/.test(amounts.previousAmount)
  )
    return unavailable();
  return {
    previousAmount: amounts.previousAmount,
    currentAmount: amounts.currentAmount,
    delta: (
      BigInt(amounts.currentAmount) - BigInt(amounts.previousAmount)
    ).toString()
  };
}

function describePeriod(period: ReceiptPeriod) {
  return {
    from: period.from.toISOString(),
    toExclusive: period.toExclusive.toISOString(),
    fromLocal: formatInTimeZone(
      period.from,
      RECEIPT_TIMEZONE,
      'dd/MM/yyyy HH:mm:ss'
    ),
    endExclusiveLocal: formatInTimeZone(
      period.toExclusive,
      RECEIPT_TIMEZONE,
      'dd/MM/yyyy HH:mm:ss'
    )
  };
}

@Injectable()
export class CashFlowComparisonQueryService {
  constructor(
    @Inject(CASH_FLOW_COMPARISON_REPOSITORY)
    private readonly repository: ICashFlowComparisonRepository,
    private readonly tenantContext: TenantContextService
  ) {}

  async compare(input: unknown) {
    const user = this.tenantContext.getCurrentUser();
    if (!user)
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Không xác định được người dùng.'
      );
    if (user.role === Role.SALES_REP) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Tính năng so sánh tiền thu chưa hỗ trợ vai trò nhân viên kinh doanh.'
      );
    }
    const now = new Date();
    const periods = resolveReceiptComparisonPeriods(input, now);
    const rows = await this.repository.compare(
      this.tenantContext.getOrganizationId(),
      periods
    );
    const summary = (
      kind: 'total' | 'unknown' | 'other_increases' | 'other_decreases'
    ) => {
      const matches = rows.filter((row) => row.kind === kind);
      if (matches.length !== 1) return unavailable();
      return movement(matches[0]);
    };
    const total = summary('total');
    const unknownCustomer = summary('unknown');
    const otherIncreases = summary('other_increases');
    const otherDecreases = summary('other_decreases');
    const customers = (kind: 'increase' | 'decrease') =>
      rows
        .filter((row) => row.kind === kind)
        .map((row) => ({
          customerId: row.customerId,
          customerName: row.customerName,
          ...movement(row)
        }));
    const increases = customers('increase');
    const decreases = customers('decrease');
    const delta = BigInt(total.delta);
    const explained = [
      ...increases,
      ...decreases,
      otherIncreases,
      otherDecreases,
      unknownCustomer
    ].reduce((sum, item) => sum + BigInt(item.delta), 0n);
    if (increases.length > 3 || decreases.length > 3 || explained !== delta)
      return unavailable();
    const previous = BigInt(total.previousAmount);
    const tenths =
      previous > 0n
        ? ((delta < 0n ? -delta : delta) * 1000n + previous / 2n) / previous
        : null;
    return {
      metric: 'tiền thu đã ghi nhận',
      timezone: RECEIPT_TIMEZONE,
      asOf: now.toISOString(),
      asOfLocal: formatInTimeZone(now, RECEIPT_TIMEZONE, 'dd/MM/yyyy HH:mm:ss'),
      periods: {
        current: describePeriod(periods.current),
        previous: describePeriod(periods.previous)
      },
      total,
      percentageChange:
        tenths === null
          ? null
          : `${delta < 0n && tenths !== 0n ? '-' : ''}${tenths / 10n}.${tenths % 10n}`,
      increases,
      decreases,
      otherIncreases,
      otherDecreases,
      unknownCustomer,
      attribution:
        BigInt(unknownCustomer.currentAmount) !== 0n ||
        BigInt(unknownCustomer.previousAmount) !== 0n
          ? 'partial'
          : 'complete',
      caveat:
        'Số liệu theo dữ liệu đã ghi nhận lúc truy vấn; có thể thay đổi khi đối soát muộn. Không gồm giao dịch chưa tạo thanh toán và không trừ hoàn tiền.'
    };
  }
}
