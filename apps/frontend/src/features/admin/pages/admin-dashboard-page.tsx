import { Building2, LayoutDashboard } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeading } from '@/components/layout/page-heading';
import { TruncatedText } from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '@/components/ui/card';
import { QueryError } from '@/components/ui/query-error';
import { Spinner } from '@/components/ui/spinner';
import { formatDateTime } from '@/lib/format';
import {
  useAdminAiUsage,
  useAdminAiUsageTrend,
  useAdminOrganizations,
} from '../api/use-admin';
import { AdminOrganizationSummaryCards } from '../components/admin-organization-summary-cards';
import { last7DayRange } from '../lib/admin-date-range';
import { ORGANIZATION_STATUS_LABELS } from '../lib/organization-status-labels';

const adminUsageChartsImport = import('../components/admin-usage-charts');
const AdminUsageCharts = lazy(() =>
  adminUsageChartsImport.then((module) => ({
    default: module.AdminUsageCharts,
  })),
);

function ChartLoadingFallback({
  hasTopOrganizations,
  hasTrend,
}: {
  hasTopOrganizations: boolean;
  hasTrend: boolean;
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <h2 className="text-balance leading-tight font-semibold">
            Tổ chức dùng AI nhiều nhất (7 ngày)
          </h2>
          <CardDescription>
            Các tổ chức gọi AI nhiều nhất trong 7 ngày qua
          </CardDescription>
        </CardHeader>
        <CardContent className="h-72 xl:h-80">
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {hasTopOrganizations
              ? 'Đang tải biểu đồ…'
              : 'Chưa có dữ liệu sử dụng.'}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <h2 className="text-balance leading-tight font-semibold">
            Xu hướng dùng AI theo ngày (7 ngày)
          </h2>
          <CardDescription>
            Số lượt gọi AI theo từng ngày trong 7 ngày qua
          </CardDescription>
        </CardHeader>
        <CardContent className="h-72 xl:h-80">
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {hasTrend ? 'Đang tải biểu đồ…' : 'Chưa có dữ liệu sử dụng.'}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminDashboardPage() {
  const [dateRange] = useState(() => last7DayRange());
  const usageQuery = useAdminAiUsage(dateRange.from, dateRange.to);
  const trendQuery = useAdminAiUsageTrend(dateRange.from, dateRange.to);
  const recentOrganizationsQuery = useAdminOrganizations(1, 5, 'ALL');
  const topOrgs = usageQuery.data?.items ?? [];
  const trend = trendQuery.data?.items ?? [];
  const recentOrganizations = recentOrganizationsQuery.data?.items ?? [];
  const isLoading = usageQuery.isPending || trendQuery.isPending;
  const error = usageQuery.isError || trendQuery.isError;

  function handleRetry() {
    void Promise.all([usageQuery.refetch(), trendQuery.refetch()]);
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="TỔNG QUAN"
        title="Tổng quan"
        description="Theo dõi tổ chức và mức sử dụng AI trên toàn hệ thống."
        icon={LayoutDashboard}
        tone="brand"
      />
      <AdminOrganizationSummaryCards />
      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Đang tải dữ liệu…"
          className="flex min-h-48 items-center justify-center rounded-xl border bg-card"
        >
          <Spinner className="size-6" />
        </div>
      ) : error ? (
        <QueryError
          message="Không thể tải dữ liệu sử dụng AI. Vui lòng thử lại."
          onRetry={handleRetry}
          isRetrying={usageQuery.isFetching || trendQuery.isFetching}
        />
      ) : (
        <Suspense
          fallback={
            <ChartLoadingFallback
              hasTopOrganizations={topOrgs.length > 0}
              hasTrend={trend.length > 0}
            />
          }
        >
          <AdminUsageCharts topOrganizations={topOrgs} trend={trend} />
        </Suspense>
      )}
      <Card className="animate-fade-up [animation-delay:120ms] motion-reduce:animate-none">
        <CardHeader className="flex-row items-center justify-between">
          <div className="space-y-1.5">
            <h2 className="leading-tight font-semibold">Tổ chức gần đây</h2>
            <CardDescription>
              Năm tổ chức đăng ký gần nhất trên hệ thống
            </CardDescription>
          </div>
          <Link
            to="/admin/organizations"
            className="inline-flex min-h-6 items-center rounded-md text-sm font-medium text-primary pointer-hover:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Xem tất cả
          </Link>
        </CardHeader>
        <CardContent>
          {recentOrganizationsQuery.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              Đang tải tổ chức…
            </p>
          ) : recentOrganizationsQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Không thể tải tổ chức gần đây.
            </p>
          ) : recentOrganizations.length === 0 ? (
            <EmptyState
              density="compact"
              icon={Building2}
              title="Chưa có tổ chức nào."
            />
          ) : (
            <ul className="divide-y">
              {recentOrganizations.map((org) => (
                <li
                  key={org.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0"
                >
                  <TruncatedText className="min-w-0 flex-1" value={org.name}>
                    {org.name || 'Không có tên tổ chức'}
                  </TruncatedText>
                  <Badge
                    variant={
                      org.status === 'ACTIVE'
                        ? 'default'
                        : org.status === 'PENDING_REVIEW'
                          ? 'secondary'
                          : 'destructive'
                    }
                  >
                    {ORGANIZATION_STATUS_LABELS[org.status]}
                  </Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(org.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
