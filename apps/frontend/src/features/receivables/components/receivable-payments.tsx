import { QueryError } from '@/components/ui/query-error';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { useOrganizationMembers } from '@/features/settings/api/use-settings';
import { actorLabel } from '@/lib/actor-label';
import { formatDateTime, formatVND } from '@/lib/format';
import { useReceivable } from '../api/use-receivables';

export function ReceivablePayments({ receivableId }: { receivableId: string }) {
  const { user } = useAuth();
  const { data, isLoading, isError, refetch, isFetching } =
    useReceivable(receivableId);
  const membersQuery = useOrganizationMembers(user?.organizationId);
  const members = membersQuery.data?.items ?? [];
  const allocations = data?.allocations ?? [];

  if (isLoading) {
    return (
      <div role="status" aria-label="Đang tải danh sách thanh toán">
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <QueryError
        message="Không thể tải danh sách thanh toán."
        onRetry={() => void refetch()}
        isRetrying={isFetching}
      />
    );
  }

  if (allocations.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Chưa có khoản thanh toán.</p>
    );
  }

  return (
    <Table>
      <TableHeader className="@max-lg:hidden">
        <TableRow>
          <TableHead>Thanh toán</TableHead>
          <TableHead>Số tiền</TableHead>
          <TableHead>Ngày</TableHead>
          <TableHead>Nguồn</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {allocations.map((allocation) => (
          <TableRow
            key={allocation.id}
            className="wrap-anywhere @max-lg:grid @max-lg:grid-cols-2 @max-lg:gap-3 @max-lg:py-3"
          >
            <TableCell className="@max-lg:col-span-2 @max-lg:p-0">
              <div className="space-y-1">
                <p className="font-medium">
                  {allocation.payerName ?? 'Khoản thanh toán'}
                </p>
              </div>
            </TableCell>
            <TableCell className="tabular-nums @max-lg:p-0 @lg:whitespace-nowrap">
              <span className="block text-xs text-muted-foreground @lg:hidden">
                Số tiền
              </span>
              {formatVND(allocation.allocatedAmount)}
            </TableCell>
            <TableCell className="@max-lg:p-0 @lg:whitespace-nowrap">
              <span className="block text-xs text-muted-foreground @lg:hidden">
                Ngày
              </span>
              {formatDateTime(allocation.allocatedAt)}
            </TableCell>
            <TableCell className="@max-lg:col-span-2 @max-lg:p-0">
              <span className="block text-xs text-muted-foreground @lg:hidden">
                Nguồn
              </span>
              {allocation.allocatedByUserId === null
                ? 'Tự động khớp'
                : actorLabel(allocation.allocatedByUserId, members)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
