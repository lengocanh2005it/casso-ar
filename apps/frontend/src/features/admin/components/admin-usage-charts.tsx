import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState } from '@/components/layout/empty-state';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card';
import { CHART_TICK, CHART_TOOLTIP_STYLE } from '@/lib/chart';
import type { AiUsageAggregateItem, AiUsageTrendPoint } from '../api/admin-api';

const trendDateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
});
const numberFormatter = new Intl.NumberFormat('vi-VN');

function formatTrendDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : trendDateFormatter.format(date);
}

function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

// The usage endpoint reports one row per (organization × model) because the
// detail table needs that split. The "busiest organizations" chart answers a
// different question, so roll the rows up and keep the heaviest callers.
export const MAX_ORGANIZATION_BARS = 6;

// Names sit under the columns and wrap over a few lines, so a short stub keeps
// six of them side by side readable; the tooltip and sr-only table carry the
// full legal name.
const COLUMN_LABEL_MAX = 18;

export function toColumnLabel(organizationName: string): string {
  if (organizationName.length <= COLUMN_LABEL_MAX) return organizationName;
  const head = organizationName.slice(0, COLUMN_LABEL_MAX);
  const lastSpace = head.lastIndexOf(' ');
  return `${lastSpace > 0 ? head.slice(0, lastSpace) : head}…`;
}

interface OrganizationUsage {
  organizationId: string;
  organizationName: string;
  columnLabel: string;
  requestCount: number;
}

export function rollUpByOrganization(
  rows: ReadonlyArray<AiUsageAggregateItem>,
): OrganizationUsage[] {
  const totals = new Map<string, OrganizationUsage>();
  for (const row of rows) {
    const existing = totals.get(row.organizationId);
    if (existing) {
      existing.requestCount += row.requestCount;
      continue;
    }
    totals.set(row.organizationId, {
      organizationId: row.organizationId,
      organizationName: row.organizationName,
      columnLabel: toColumnLabel(row.organizationName),
      requestCount: row.requestCount,
    });
  }

  return [...totals.values()]
    .sort((a, b) => b.requestCount - a.requestCount)
    .slice(0, MAX_ORGANIZATION_BARS);
}

interface AdminUsageChartsProps {
  topOrganizations: AiUsageAggregateItem[];
  trend: AiUsageTrendPoint[];
}

export function AdminUsageCharts({
  topOrganizations,
  trend,
}: AdminUsageChartsProps) {
  const organizationUsage = rollUpByOrganization(topOrganizations);

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card className="animate-fade-up motion-reduce:animate-none">
        <CardHeader>
          <h2 className="text-balance leading-tight font-semibold">
            Tổ chức dùng AI nhiều nhất (7 ngày)
          </h2>
          <CardDescription>
            Các tổ chức gọi AI nhiều nhất trong 7 ngày qua
          </CardDescription>
        </CardHeader>
        <CardContent className="h-72 xl:h-80">
          {organizationUsage.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                density="compact"
                icon={BarChart3}
                title="Chưa có dữ liệu sử dụng."
              />
            </div>
          ) : (
            <>
              <div
                role="img"
                aria-label="Biểu đồ tổ chức dùng AI nhiều nhất trong 7 ngày"
                className="h-full"
              >
                <ResponsiveContainer width="100%" height="100%">
                  {/* Vertical columns: the name sits under the bar and wraps,
                  instead of a horizontal layout that reserved a wide empty
                  axis before a single short bar. */}
                  <BarChart
                    data={organizationUsage}
                    margin={{ left: 8, right: 16, top: 8 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      type="category"
                      dataKey="columnLabel"
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      interval={0}
                      height={44}
                    />
                    <YAxis
                      type="number"
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      width={44}
                      tickFormatter={formatNumber}
                    />
                    <Tooltip
                      {...CHART_TOOLTIP_STYLE}
                      formatter={(value) => [
                        formatNumber(Number(value)),
                        'Lượt gọi',
                      ]}
                      labelFormatter={(_, payload) =>
                        String(payload?.[0]?.payload?.organizationName ?? '')
                      }
                    />
                    <Bar
                      dataKey="requestCount"
                      name="Lượt gọi"
                      maxBarSize={48}
                      fill="var(--chart-1)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="sr-only">
                <table>
                  <caption>Tổ chức dùng AI nhiều nhất trong 7 ngày</caption>
                  <thead>
                    <tr>
                      <th scope="col">Tổ chức</th>
                      <th scope="col">Lượt gọi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {organizationUsage.map((entry) => (
                      <tr key={entry.organizationId}>
                        <th scope="row">{entry.organizationName}</th>
                        <td>{formatNumber(entry.requestCount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="animate-fade-up motion-reduce:animate-none [animation-delay:80ms]">
        <CardHeader>
          <h2 className="text-balance leading-tight font-semibold">
            Xu hướng dùng AI theo ngày (7 ngày)
          </h2>
          <CardDescription>
            Số lượt gọi AI theo từng ngày trong 7 ngày qua
          </CardDescription>
        </CardHeader>
        <CardContent className="h-72 xl:h-80">
          {trend.length === 0 ? (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                density="compact"
                icon={BarChart3}
                title="Chưa có dữ liệu sử dụng."
              />
            </div>
          ) : (
            <>
              <div
                role="img"
                aria-label="Biểu đồ xu hướng dùng AI theo ngày trong 7 ngày"
                className="h-full"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend}>
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      interval="preserveStartEnd"
                      minTickGap={12}
                      tickFormatter={(value: string) => formatTrendDate(value)}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      tickFormatter={formatNumber}
                    />
                    <Tooltip
                      {...CHART_TOOLTIP_STYLE}
                      formatter={(value) => [
                        formatNumber(Number(value)),
                        'Lượt gọi',
                      ]}
                      labelFormatter={(value) => formatTrendDate(String(value))}
                    />
                    <Line
                      type="monotone"
                      dataKey="requestCount"
                      name="Lượt gọi"
                      stroke="var(--chart-2)"
                      strokeWidth={2}
                      // A one-day range has a single point: with dots off it
                      // drew one meaningless horizontal rule.
                      dot={trend.length === 1}
                      activeDot={{ r: 4 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {trend.length === 1 && (
                <p
                  data-testid="admin-trend-single-point-marker"
                  className="sr-only"
                >
                  Khoảng đã chọn chỉ có một ngày dữ liệu:{' '}
                  {formatTrendDate(trend[0].date)} với{' '}
                  {formatNumber(trend[0].requestCount)} lượt gọi.
                </p>
              )}
              <div className="sr-only">
                <table>
                  <caption>Xu hướng dùng AI theo ngày trong 7 ngày</caption>
                  <thead>
                    <tr>
                      <th scope="col">Ngày</th>
                      <th scope="col">Lượt gọi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trend.map((point) => (
                      <tr key={point.date}>
                        <th scope="row">{formatTrendDate(point.date)}</th>
                        <td>{formatNumber(point.requestCount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
