import { History } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { PageHeading } from '@/components/layout/page-heading';
import { SectionCard } from '@/components/layout/section-card';
import { CardPagination } from '@/components/shared/card-pagination';
import { Button } from '@/components/ui/button';
import { Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import type { ReceivableStatus } from '@/features/receivables/types';
import { formatCount } from '@/lib/format';
import { useCsvExport } from '@/lib/use-csv-export';
import { useUrlQueryParams } from '@/lib/use-url-query-params';
import { exportReceivableBalanceHistoryCsv } from '../api/receivable-balance-history-api';
import {
  useReceivableBalanceHistory,
  useReceivableBalanceHistorySummary,
} from '../api/use-receivable-balance-history';
import {
  ReceivableBalanceHistoryFilters,
  type ReceivableBalanceHistoryFilterValues,
} from '../components/receivable-balance-history-filters';
import { ReceivableBalanceHistoryKpis } from '../components/receivable-balance-history-kpis';
import {
  ReceivableBalanceHistoryEmpty,
  ReceivableBalanceHistoryTable,
} from '../components/receivable-balance-history-table';
import type {
  ReceivableBalanceHistoryFilters as Filters,
  ReceivableBalanceHistoryChangeSource,
} from '../types';

const DEFAULT_LIMIT = 20;

const ReceivableBalanceHistoryCharts = lazy(() =>
  import('../components/receivable-balance-history-charts').then((module) => ({
    default: module.ReceivableBalanceHistoryCharts,
  })),
);

function ChartLoadingFallback() {
  return (
    <div
      aria-busy="true"
      aria-label="Đang tải biểu đồ"
      className="grid gap-4 lg:grid-cols-2"
      role="status"
    >
      <div className="rounded-xl border bg-card p-6">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-5 h-52 w-full rounded-lg" />
      </div>
      <div className="rounded-xl border bg-card p-6">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-5 h-52 w-full rounded-lg" />
      </div>
    </div>
  );
}

function defaultDateWindow(): { from: string; to: string } {
  const now = new Date();
  const to = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const fromDate = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
  const from = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(fromDate);
  return { from, to };
}

function isValidStatus(value: string | null): value is ReceivableStatus {
  return (
    value !== null &&
    [
      'DRAFT',
      'OPEN',
      'PARTIALLY_PAID',
      'PAID',
      'WRITTEN_OFF',
      'CANCELLED',
    ].includes(value)
  );
}

function isValidChangeSource(
  value: string | null,
): value is ReceivableBalanceHistoryChangeSource {
  return (
    value !== null &&
    [
      'CREATE',
      'ALLOCATE',
      'UNDO',
      'CANCEL',
      'WRITE_OFF',
      'ROLLOUT_BASELINE',
    ].includes(value)
  );
}

export function ReceivableBalanceHistoryPage() {
  const { searchParams, setPage, patch } = useUrlQueryParams();
  const defaultWindow = useMemo(defaultDateWindow, []);

  const from = searchParams.get('from') ?? defaultWindow.from;
  const to = searchParams.get('to') ?? defaultWindow.to;
  const receivableId = searchParams.get('receivableId') ?? '';
  const search = searchParams.get('search') ?? '';
  const status = isValidStatus(searchParams.get('status'))
    ? (searchParams.get('status') as ReceivableStatus)
    : undefined;
  const changeSource = isValidChangeSource(searchParams.get('changeSource'))
    ? (searchParams.get('changeSource') as ReceivableBalanceHistoryChangeSource)
    : undefined;
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const filters: Filters = useMemo(
    () => ({
      from,
      to,
      ...(receivableId ? { receivableId } : {}),
      ...(search ? { search } : {}),
      ...(status ? { status } : {}),
      ...(changeSource ? { changeSource } : {}),
    }),
    [from, to, receivableId, search, status, changeSource],
  );

  const { isExporting, exportCsv } = useCsvExport();
  const listQuery = useReceivableBalanceHistory({
    ...filters,
    page,
    limit: DEFAULT_LIMIT,
  });
  const summaryQuery = useReceivableBalanceHistorySummary(filters);

  useEffect(() => {
    if (!searchParams.get('from') && !searchParams.get('to')) {
      patch(
        (next) => {
          next.set('from', defaultWindow.from);
          next.set('to', defaultWindow.to);
        },
        { replace: true },
      );
    }
  }, [searchParams, patch, defaultWindow]);

  function updateFilterValues(values: ReceivableBalanceHistoryFilterValues) {
    patch((next) => {
      for (const key of [
        'from',
        'to',
        'receivableId',
        'search',
        'status',
        'changeSource',
      ]) {
        next.delete(key);
      }
      if (values.from) next.set('from', values.from);
      if (values.to) next.set('to', values.to);
      if (values.receivableId) next.set('receivableId', values.receivableId);
      if (values.search) next.set('search', values.search);
      if (values.status) next.set('status', values.status);
      if (values.changeSource) {
        next.set('changeSource', values.changeSource);
      }
      next.set('page', '1');
    });
  }

  async function handleExport() {
    await exportCsv(
      () => exportReceivableBalanceHistoryCsv(filters),
      'receivable-balance-history.csv',
    );
  }

  const totalPages = Math.max(
    1,
    Math.ceil((listQuery.data?.total ?? 0) / DEFAULT_LIMIT),
  );

  if (listQuery.isLoading || summaryQuery.isLoading) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="BÁO CÁO"
          title="Lịch sử công nợ"
          description="Lịch sử biến động số dư công nợ theo thời gian."
          icon={History}
          tone="info"
          actions={
            <Button variant="outline" disabled>
              Xuất CSV
            </Button>
          }
        />
        <ReceivableBalanceHistoryKpis summary={undefined} isLoading />
        <TableSkeleton rows={5} />
      </div>
    );
  }

  if (listQuery.isError || summaryQuery.isError) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="BÁO CÁO"
          title="Lịch sử công nợ"
          description="Lịch sử biến động số dư công nợ theo thời gian."
          icon={History}
          tone="info"
        />
        <div
          className="flex flex-col items-center gap-3 rounded-xl border bg-card py-10 text-center text-muted-foreground"
          role="alert"
        >
          Không thể tải dữ liệu lịch sử công nợ. Vui lòng thử lại sau.
          <Button
            type="button"
            variant="outline"
            disabled={listQuery.isFetching || summaryQuery.isFetching}
            onClick={() => {
              void listQuery.refetch();
              void summaryQuery.refetch();
            }}
          >
            {listQuery.isFetching || summaryQuery.isFetching
              ? 'Đang thử lại…'
              : 'Thử lại'}
          </Button>
        </div>
      </div>
    );
  }

  const items = listQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="BÁO CÁO"
        title="Lịch sử công nợ"
        description="Lịch sử biến động số dư công nợ theo thời gian."
        icon={History}
        tone="info"
        actions={
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={isExporting}
            aria-busy={isExporting}
          >
            {isExporting && <Spinner className="size-4" />}
            <span aria-live="polite">
              {isExporting ? 'Đang xuất…' : 'Xuất CSV'}
            </span>
          </Button>
        }
      />
      <ReceivableBalanceHistoryFilters
        values={{
          from,
          to,
          receivableId,
          search,
          status: status ?? '',
          changeSource: changeSource ?? '',
        }}
        onChange={updateFilterValues}
      />
      <ReceivableBalanceHistoryKpis
        summary={summaryQuery.data}
        isLoading={false}
      />
      <Suspense fallback={<ChartLoadingFallback />}>
        <ReceivableBalanceHistoryCharts
          dailySeries={summaryQuery.data?.dailySeries ?? []}
          sourceDistribution={summaryQuery.data?.sourceDistribution ?? []}
        />
      </Suspense>
      <SectionCard
        icon={History}
        title="Biến động số dư"
        description="Các thay đổi số dư theo bộ lọc đã chọn."
      >
        {items.length === 0 ? (
          <ReceivableBalanceHistoryEmpty />
        ) : (
          <ReceivableBalanceHistoryTable items={items} />
        )}
        <CardPagination
          page={page}
          totalPages={totalPages}
          summary={`${formatCount(listQuery.data?.total ?? 0)} thay đổi`}
          onPageChange={setPage}
        />
      </SectionCard>
    </div>
  );
}
