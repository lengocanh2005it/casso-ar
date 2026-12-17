import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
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

interface OrganizationUsage {
  organizationId: string;
  organizationName: string;
  axisLabel: string;
  requestCount: number;
}

// Vietnamese legal names reach 60+ characters, which no axis width can hold
// without squeezing the bars out of the card. Trim the middle — the tail is
// the part that tells two similar company names apart — and let the tooltip
// carry the full name. The cut lands on a word boundary: a fixed character
// count sliced names mid-word ("…ng ạn An Tâm"), which read as garbage.
const AXIS_LABEL_MAX = 26;

export function toAxisLabel(organizationName: string): string {
  if (organizationName.length <= AXIS_LABEL_MAX) return organizationName;
  const headBudget = Math.ceil((AXIS_LABEL_MAX - 1) / 2);
  const tailBudget = AXIS_LABEL_MAX - 1 - headBudget;
  const headWords = organizationName.slice(0, headBudget).split(/\s+/);
  // Drop the last word unless the cut already landed right after a space.
  if (organizationName[headBudget] !== ' ' && headWords.length > 1) {
    headWords.pop();
  }
  const head = headWords.join(' ');
  // Walk back from the end by whole words while they still fit the budget, so
  // the tail is never sliced mid-word.
  const tailWords = organizationName.split(/\s+/);
  const tailParts: string[] = [];
  let tailLength = 0;
  for (let index = tailWords.length - 1; index > 0; index--) {
    const word = tailWords[index];
    const nextLength = tailLength + (tailParts.length ? 1 : 0) + word.length;
    if (nextLength > tailBudget) break;
    tailParts.unshift(word);
    tailLength = nextLength;
  }
  const tail =
    tailParts.length > 0
      ? tailParts.join(' ')
      : organizationName.slice(-tailBudget);
  return `${head}…${tail}`;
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
      axisLabel: toAxisLabel(row.organizationName),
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
  // A fixed 200px of names left a phone only a third of the card for bars.
  const [chartWidth, setChartWidth] = useState(0);
  const axisWidth = chartWidth ? Math.min(200, chartWidth * 0.4) : 200;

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
                <ResponsiveContainer
                  width="100%"
                  height="100%"
                  onResize={(width) => setChartWidth(width)}
                >
                  {/* Horizontal bars: Vietnamese legal names need the vertical
                  axis, and as columns they collided until Recharts dropped
                  most of the ticks. */}
                  <BarChart
                    data={organizationUsage}
                    layout="vertical"
                    margin={{ left: 8, right: 16 }}
                  >
                    <CartesianGrid
                      stroke="var(--border)"
                      strokeDasharray="3 3"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      minTickGap={12}
                      tickFormatter={formatNumber}
                    />
                    <YAxis
                      type="category"
                      dataKey="axisLabel"
                      tickLine={false}
                      axisLine={false}
                      tick={CHART_TICK}
                      width={axisWidth}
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
                      maxBarSize={32}
                      fill="var(--chart-1)"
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
