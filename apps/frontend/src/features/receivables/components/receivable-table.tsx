import { ReceivableStatus } from '@casso-ar/shared-types';
import { Receipt, SearchX } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/layout/empty-state';
import { ReceivableStatusBadge } from '@/components/receivable-status-badge';
import { InitialsAvatar } from '@/components/shared/initials-avatar';
import {
  TruncatedName,
  TruncatedText,
} from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate, formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import { getReceivableDisplayName } from '../receivable-label';
import type { Receivable } from '../types';

// Below xl each row becomes a 3-column card (checkbox | details | amount) via
// CSS grid, so the same DOM serves both layouts. The status cell spans the
// details + amount columns (grid items may share an area) so wide badges do
// not widen the amount column and squeeze the customer name:
//   [☐] Customer name              19.200.000 ₫
//       INV-001 / Khoản phải thu        Đang thu
//       29/04/2026  Quá hạn
const MOBILE_ROW =
  'motion-safe:animate-fade-up motion-reduce:animate-none max-xl:my-1 max-xl:rounded-lg max-xl:border-0 max-xl:ring-1 max-xl:ring-inset max-xl:ring-border max-xl:bg-background max-xl:shadow-card max-xl:grid max-xl:grid-cols-[auto_minmax(0,1fr)_auto] lg:max-xl:grid-cols-[auto_minmax(0,1fr)_10rem_11rem] max-xl:items-center max-xl:gap-x-3 max-xl:gap-y-0.5 max-xl:pl-2 max-xl:pr-3 max-xl:py-3 max-sm:gap-y-0 max-sm:py-1.5 max-sm:@container/receivable';

export function ReceivableTable({
  receivables,
  selectedIds,
  onToggle,
  onToggleAll,
  allSelected,
  isFiltered = false,
  canCreate = false,
  selectable = true,
}: {
  receivables: Receivable[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  allSelected: boolean;
  isFiltered?: boolean;
  canCreate?: boolean;
  /** Off for roles with no bulk action: a checkbox would do nothing. */
  selectable?: boolean;
}) {
  const selectionId = useId();
  function isBulkEligible(status: Receivable['status']): boolean {
    return (
      status === ReceivableStatus.OPEN ||
      status === ReceivableStatus.PARTIALLY_PAID
    );
  }

  if (receivables.length === 0) {
    return isFiltered ? (
      <EmptyState
        density="compact"
        icon={SearchX}
        title="Không có khoản phải thu phù hợp"
        description="Thử đổi từ khóa tìm kiếm hoặc trạng thái lọc."
      />
    ) : (
      <EmptyState
        density="compact"
        icon={Receipt}
        title="Chưa có khoản phải thu nào"
        description={
          canCreate
            ? 'Bấm “Tạo khoản phải thu” hoặc “Nhập hóa đơn” ở đầu trang để bắt đầu theo dõi công nợ.'
            : 'Khoản phải thu của tổ chức sẽ hiển thị tại đây.'
        }
      />
    );
  }

  return (
    <Table>
      <TableHeader className="max-xl:hidden">
        <TableRow>
          {selectable && (
            <TableHead className="w-10">
              <label
                htmlFor={`${selectionId}-all`}
                className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center max-xl:min-h-11 max-xl:min-w-11"
              >
                <Checkbox
                  id={`${selectionId}-all`}
                  aria-label="Chọn tất cả"
                  checked={allSelected}
                  onCheckedChange={onToggleAll}
                />
              </label>
            </TableHead>
          )}
          <TableHead>Hóa đơn</TableHead>
          <TableHead>Khách hàng</TableHead>
          <TableHead className="max-2xl:hidden text-right">Phải thu</TableHead>
          <TableHead className="text-right">Còn lại</TableHead>
          <TableHead>Hạn thanh toán</TableHead>
          <TableHead>Trạng thái</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {receivables.map((receivable) => {
          const customerName =
            receivable.customerName ?? 'Chưa có tên khách hàng';

          return (
            <TableRow
              key={receivable.id}
              className={cn(
                MOBILE_ROW,
                !selectable && 'max-xl:pr-3 max-xl:pl-0',
              )}
            >
              {selectable && (
                <TableCell className="lg:max-xl:row-span-2 lg:max-xl:self-center max-xl:col-start-1 max-xl:row-span-3 max-sm:row-span-4 max-xl:row-start-1 max-xl:self-start max-xl:p-0">
                  <label
                    htmlFor={`${selectionId}-${receivable.id}`}
                    className="inline-flex min-h-9 min-w-9 cursor-pointer items-center justify-center max-xl:min-h-11 max-xl:min-w-11"
                  >
                    <Checkbox
                      id={`${selectionId}-${receivable.id}`}
                      aria-label={`Chọn ${getReceivableDisplayName(receivable.invoiceNumber)}`}
                      checked={selectedIds.includes(receivable.id)}
                      disabled={!isBulkEligible(receivable.status)}
                      onCheckedChange={() => onToggle(receivable.id)}
                    />
                  </label>
                </TableCell>
              )}
              <TableCell className="min-w-0 whitespace-nowrap max-xl:col-start-2 max-xl:row-start-2 max-xl:p-0 max-xl:text-xs @max-[15rem]/receivable:col-end-4">
                <Link
                  to={`/receivables/${receivable.id}`}
                  className={
                    receivable.invoiceNumber
                      ? 'flex min-h-6 max-w-40 2xl:max-w-48 items-center rounded-sm font-medium text-primary pointer-hover:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-xl:min-h-11 max-xl:max-w-full'
                      : 'flex min-h-6 max-w-40 2xl:max-w-48 items-center rounded-sm font-medium text-muted-foreground pointer-hover:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-xl:min-h-11 max-xl:max-w-full'
                  }
                >
                  <TruncatedText
                    className="block min-w-0 flex-1 truncate"
                    value={getReceivableDisplayName(receivable.invoiceNumber)}
                  >
                    {getReceivableDisplayName(receivable.invoiceNumber)}
                  </TruncatedText>
                </Link>
                {!receivable.invoiceNumber && (
                  <p className="max-w-40 text-xs whitespace-normal text-muted-foreground 2xl:max-w-48 max-xl:hidden">
                    Không có hóa đơn · tạo {formatDate(receivable.createdAt)}
                  </p>
                )}
              </TableCell>
              <TableCell className="max-w-56 2xl:max-w-72 max-sm:col-end-4 max-xl:col-start-2 max-xl:row-start-1 max-xl:max-w-none max-xl:p-0">
                <div className="flex min-w-0 items-center gap-2">
                  <InitialsAvatar
                    name={customerName}
                    size="sm"
                    className="max-xl:hidden"
                  />
                  <TruncatedName
                    name={customerName}
                    className="block max-xl:font-medium xl:line-clamp-2 xl:min-w-40 xl:whitespace-normal"
                  />
                </div>
              </TableCell>
              <TableCell className="text-right whitespace-nowrap tabular-nums max-2xl:hidden">
                {formatVND(receivable.originalAmount)}
              </TableCell>
              <TableCell className="text-right font-semibold whitespace-nowrap tabular-nums lg:max-xl:col-start-4 lg:max-xl:justify-self-end max-xl:col-start-3 max-xl:row-start-1 max-sm:col-start-2 max-sm:col-end-4 max-sm:row-start-4 max-sm:justify-self-end max-xl:max-w-[45vw] max-sm:max-w-full max-xl:p-0 max-xl:whitespace-normal max-xl:wrap-anywhere">
                {formatVND(receivable.remainingAmount)}
              </TableCell>
              <TableCell className="lg:max-xl:col-span-1 lg:max-xl:col-start-3 lg:max-xl:row-span-2 lg:max-xl:row-start-1 max-xl:col-span-2 max-xl:col-start-2 max-xl:row-start-3 max-xl:p-0 max-xl:text-xs max-xl:text-muted-foreground">
                <div className="flex items-center gap-2 whitespace-nowrap @max-[15rem]/receivable:flex-wrap">
                  {formatDate(receivable.dueDate)}
                  {receivable.isOverdue && (
                    <Badge variant="destructive">Quá hạn</Badge>
                  )}
                </div>
              </TableCell>
              <TableCell className="lg:max-xl:col-start-4 max-xl:col-start-3 max-xl:row-start-2 max-xl:justify-self-end max-xl:p-0 @max-[15rem]/receivable:col-start-2 @max-[15rem]/receivable:col-end-4 @max-[15rem]/receivable:row-start-5 @max-[15rem]/receivable:justify-self-start">
                <div className="flex gap-2 xl:flex-wrap xl:gap-1 max-xl:flex-col max-xl:items-end max-xl:gap-0.5 lg:max-xl:flex-row lg:max-xl:flex-wrap lg:max-xl:justify-end lg:max-xl:gap-1 @max-[15rem]/receivable:flex-row @max-[15rem]/receivable:flex-wrap">
                  <ReceivableStatusBadge status={receivable.status} />
                  {receivable.isDisputed && (
                    <Badge variant="outline">Tranh chấp</Badge>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
