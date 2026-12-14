import { BarChart3 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeading } from '@/components/layout/page-heading';
import {
  TruncatedName,
  TruncatedText,
} from '@/components/shared/truncated-text';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { QueryError } from '@/components/ui/query-error';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAdminAiUsage } from '../api/use-admin';
import { last7DayRange } from '../lib/admin-date-range';

const numberFormatter = new Intl.NumberFormat('vi-VN');

export function AdminAiUsagePage() {
  // Land on a real window instead of an empty date form: the operator sees
  // the last 7 days immediately and can still narrow it down.
  const [range, setRange] = useState(last7DayRange);
  const [submittedRange, setSubmittedRange] = useState(range);
  // The first load runs without the operator asking, so the submit button
  // only shows its busy state for a refresh they actually triggered.
  const [awaitingRefresh, setAwaitingRefresh] = useState(false);
  const usageQuery = useAdminAiUsage(submittedRange.from, submittedRange.to);
  const items = usageQuery.data?.items ?? [];
  const isRefreshing = awaitingRefresh && usageQuery.isFetching;

  useEffect(() => {
    if (!usageQuery.isFetching) setAwaitingRefresh(false);
  }, [usageQuery.isFetching]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAwaitingRefresh(true);
    setSubmittedRange(range);
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="PHÂN TÍCH"
        title="Sử dụng AI"
        description="Theo dõi mức sử dụng AI theo tổ chức và khoảng thời gian."
        icon={BarChart3}
        tone="ai"
      />
      <form
        aria-label="Lọc mức sử dụng"
        onSubmit={handleSubmit}
        className="flex w-fit max-w-full flex-wrap items-end gap-3 rounded-xl border bg-card p-3 sm:p-4"
      >
        <div className="space-y-2">
          <Label htmlFor="from">Từ ngày</Label>
          <Input
            id="from"
            name="from"
            autoComplete="off"
            type="date"
            value={range.from}
            onChange={(event) =>
              setRange((current) => ({
                ...current,
                from: event.target.value,
              }))
            }
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="to">Đến ngày</Label>
          <Input
            id="to"
            name="to"
            autoComplete="off"
            type="date"
            value={range.to}
            onChange={(event) =>
              setRange((current) => ({
                ...current,
                to: event.target.value,
              }))
            }
            required
          />
        </div>
        <Button type="submit" disabled={isRefreshing}>
          {isRefreshing ? (
            <>
              <Spinner className="size-4" />
              Đang tải…
            </>
          ) : (
            'Xem'
          )}
        </Button>
      </form>
      {usageQuery.isError && (
        <QueryError
          message="Không thể tải dữ liệu sử dụng. Kiểm tra khoảng thời gian và thử lại."
          onRetry={() => void usageQuery.refetch()}
          isRetrying={usageQuery.isFetching}
        />
      )}
      {usageQuery.data && items.length === 0 && (
        <Card>
          <CardContent>
            <EmptyState
              density="compact"
              icon={BarChart3}
              title="Chưa có dữ liệu sử dụng trong khoảng thời gian đã chọn."
            />
          </CardContent>
        </Card>
      )}
      {(usageQuery.isPending || items.length > 0) && (
        <div
          data-testid="admin-ai-usage-table"
          className="animate-fade-up overflow-hidden rounded-xl border bg-card shadow-card motion-reduce:animate-none"
        >
          {usageQuery.isPending ? (
            <TableSkeleton rows={5} />
          ) : (
            <Table className="lg:table-gutter">
              <TableHeader className="max-lg:hidden">
                <TableRow>
                  <TableHead>Tổ chức</TableHead>
                  <TableHead className="max-xl:hidden">Mô hình</TableHead>
                  <TableHead className="font-mono">Lượt gọi</TableHead>
                  <TableHead className="font-mono">Token</TableHead>
                  <TableHead className="font-mono">Lỗi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow
                    key={`${item.organizationId}-${item.model}`}
                    className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)] max-lg:px-2"
                  >
                    <TableCell className="max-lg:min-w-0 lg:w-2/5 lg:max-w-0">
                      <TruncatedName
                        name={item.organizationName || 'Không có tên tổ chức'}
                      />
                      <TruncatedText
                        className="mt-0.5 block truncate text-xs text-muted-foreground xl:hidden"
                        value={item.model}
                        translate="no"
                      >
                        {item.model || 'Không xác định'}
                      </TruncatedText>
                      <span className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground lg:hidden">
                        <span>
                          Lượt gọi: {numberFormatter.format(item.requestCount)}
                        </span>
                        <span>
                          Token: {numberFormatter.format(item.totalTokens)}
                        </span>
                        <span>
                          Lỗi: {numberFormatter.format(item.errorCount)}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="w-1/3 max-w-0 max-xl:hidden">
                      <TruncatedText
                        className="block truncate"
                        value={item.model}
                        translate="no"
                      >
                        {item.model || 'Không xác định'}
                      </TruncatedText>
                    </TableCell>
                    <TableCell className="font-mono tabular-nums max-lg:hidden">
                      {numberFormatter.format(item.requestCount)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums max-lg:hidden">
                      {numberFormatter.format(item.totalTokens)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums max-lg:hidden">
                      {numberFormatter.format(item.errorCount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </div>
  );
}
