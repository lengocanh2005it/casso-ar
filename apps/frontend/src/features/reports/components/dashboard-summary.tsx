import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Hand,
  TrendingUp,
  Users,
} from 'lucide-react';
import { EmptyState } from '@/components/layout/empty-state';
import { MetricCard } from '@/components/metric-card';
import { InitialsAvatar } from '@/components/shared/initials-avatar';
import { TruncatedName } from '@/components/shared/truncated-text';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { breakableAmount, formatVND } from '@/lib/format';
import type { DashboardSummary as DashboardSummaryData } from '../types';

function formatRate(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 100)}%`;
}

export function DashboardSummary({
  summary,
}: {
  summary: DashboardSummaryData;
}) {
  return (
    <div className="space-y-4">
      <section aria-labelledby="reports-debt-summary">
        <p
          id="reports-debt-summary"
          className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground"
        >
          Công nợ hiện tại
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:max-lg:[&>*:last-child:nth-child(odd)]:col-span-2">
          <MetricCard
            label="Tổng công nợ còn lại"
            description="Tất cả công nợ chưa thanh toán"
            value={formatVND(summary.totalOutstanding)}
            amount={summary.totalOutstanding}
            icon={CircleDollarSign}
            variant="default"
          />
          <MetricCard
            label="Công nợ quá hạn"
            description="Công nợ đã vượt ngày đến hạn"
            value={formatVND(summary.totalOverdue)}
            amount={summary.totalOverdue}
            icon={AlertTriangle}
            variant="danger"
          />
          <MetricCard
            label="Tỷ lệ quá hạn"
            description="Tỷ lệ công nợ quá hạn trên tổng"
            value={formatRate(summary.overdueRate)}
            icon={Clock}
            variant="warning"
            empty={summary.totalOutstanding === '0'}
          />
        </div>
      </section>

      <section aria-labelledby="reports-collection-summary">
        <p
          id="reports-collection-summary"
          className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground"
        >
          Hiệu quả thu hồi &amp; dự báo
        </p>
        {/* The three headline numbers above already own the top row, so the
            six supporting figures share one denser grid instead of three
            equally-weighted rows. */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {summary.autoMatchRate === null &&
          summary.manualHandlingRate === null &&
          summary.reminderEffectiveness === null ? (
            // Three dead tiles say less than one sentence: nothing was
            // matched, handled or reminded this month.
            <p
              data-testid="reports-recovery-empty"
              className="rounded-xl border border-dashed bg-muted/20 px-4 py-3 text-sm text-muted-foreground sm:col-span-2 lg:col-span-3 2xl:col-span-6"
            >
              Chưa có giao dịch hay nhắc nợ trong tháng này
            </p>
          ) : (
            <>
              <MetricCard
                label="Khớp tự động"
                description="Tỷ lệ giao dịch khớp tự động"
                value={formatRate(summary.autoMatchRate)}
                icon={CheckCircle2}
                variant="success"
                empty={summary.autoMatchRate === null}
                className="[&_p]:text-base @xs:text-lg"
              />
              <MetricCard
                label="Xử lý thủ công"
                description="Tỷ lệ giao dịch cần xử lý thủ công"
                value={formatRate(summary.manualHandlingRate)}
                icon={Hand}
                variant="warning"
                empty={summary.manualHandlingRate === null}
                className="[&_p]:text-base @xs:text-lg"
              />
              <MetricCard
                label="Hiệu quả nhắc thanh toán"
                description="Tỷ lệ thu được sau khi nhắc"
                value={formatRate(summary.reminderEffectiveness)}
                icon={Bell}
                variant="default"
                empty={summary.reminderEffectiveness === null}
                className="[&_p]:text-base @xs:text-lg"
              />
              {summary.reminderEffectiveness === null && (
                <p className="text-xs text-muted-foreground">
                  Chưa có nhắc nợ tháng này
                </p>
              )}
            </>
          )}
          <MetricCard
            label="Dự báo thu 7 ngày"
            description="Dự kiến thu trong 7 ngày tới"
            value={formatVND(summary.cashForecast.forecast7d)}
            amount={summary.cashForecast.forecast7d}
            icon={TrendingUp}
            variant="success"
            className="[&_p]:text-base @xs:text-lg"
          />
          <MetricCard
            label="Dự báo thu 14 ngày"
            description="Dự kiến thu trong 14 ngày tới"
            value={formatVND(summary.cashForecast.forecast14d)}
            amount={summary.cashForecast.forecast14d}
            icon={TrendingUp}
            variant="success"
            className="[&_p]:text-base @xs:text-lg"
          />
          <MetricCard
            label="Dự báo thu 30 ngày"
            description="Dự kiến thu trong 30 ngày tới"
            value={formatVND(summary.cashForecast.forecast30d)}
            amount={summary.cashForecast.forecast30d}
            icon={TrendingUp}
            variant="success"
            className="[&_p]:text-base @xs:text-lg"
          />
        </div>
      </section>

      <Card className="overflow-hidden">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users aria-hidden="true" className="size-4 text-destructive" />
            <CardTitle>Khách hàng quá hạn nhiều nhất</CardTitle>
          </div>
          <CardDescription>
            Top khách hàng có tổng công nợ quá hạn cao nhất
          </CardDescription>
        </CardHeader>
        <CardContent>
          {summary.topOverdueCustomers.length === 0 ? (
            <EmptyState
              density="compact"
              icon={Users}
              title="Chưa có khách hàng quá hạn"
              description="Danh sách sẽ xuất hiện khi có khoản quá hạn cần theo dõi."
            />
          ) : (
            <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-border/70 lg:grid-cols-2 lg:[&>*:nth-child(odd)]:border-r">
              {summary.topOverdueCustomers.map((customer) => (
                <div
                  key={customer.customerId}
                  className="-mb-px flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-border/70 px-3 py-3 text-sm"
                >
                  <div className="flex min-w-44 flex-1 items-center gap-3">
                    <InitialsAvatar name={customer.customerName} size="sm" />
                    <TruncatedName
                      name={customer.customerName}
                      className="font-medium"
                    />
                  </div>
                  <span className="ml-auto max-w-full shrink-0 rounded-lg bg-destructive/10 px-2.5 py-1 text-right font-semibold tabular-nums text-destructive-strong">
                    {breakableAmount(formatVND(customer.totalOverdue))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
