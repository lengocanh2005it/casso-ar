import { History } from 'lucide-react';
import { Fragment } from 'react';
import { EmptyState } from '@/components/layout/empty-state';
import { ReceivableStatusBadge } from '@/components/receivable-status-badge';
import { TruncatedText } from '@/components/shared/truncated-text';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateTime, formatVND } from '@/lib/format';
import { useUrlQueryParams } from '@/lib/use-url-query-params';
import type { ReceivableBalanceHistoryListItem } from '../types';

const ACTOR_LABELS: Record<string, string> = {
  USER: 'Người dùng',
  WEBHOOK: 'Webhook',
  SYSTEM: 'Hệ thống',
};

const CHANGE_SOURCE_LABELS: Record<string, string> = {
  CREATE: 'Tạo mới',
  ALLOCATE: 'Phân bổ',
  UNDO: 'Hoàn tác',
  CANCEL: 'Hủy',
  WRITE_OFF: 'Xóa nợ',
  ROLLOUT_BASELINE: 'Dữ liệu khởi tạo',
};

const REASON_CODE_LABELS: Record<string, string> = {
  RECEIVABLE_CREATED: 'Tạo khoản phải thu',
  PAYMENT_ALLOCATED: 'Phân bổ thanh toán',
  PAYMENT_ALLOCATION_UNDONE: 'Hoàn tác phân bổ thanh toán',
  RECEIVABLE_CANCELLED: 'Hủy khoản phải thu',
  RECEIVABLE_WRITTEN_OFF: 'Xóa nợ khoản phải thu',
  ROLLOUT_BASELINE: 'Dữ liệu khởi tạo',
};

function DetailRow({ item }: { item: ReceivableBalanceHistoryListItem }) {
  return (
    <TableRow className="bg-muted/30 max-xl:grid max-xl:px-2">
      <TableCell
        colSpan={8}
        className="min-[880px]:max-xl:col-span-3 max-xl:col-span-2"
      >
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Lý do</dt>
            <dd>
              {item.reasonCode
                ? (REASON_CODE_LABELS[item.reasonCode] ?? 'Lý do khác')
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Ghi chú</dt>
            <dd className="break-words">{item.note ?? '—'}</dd>
          </div>
        </dl>
      </TableCell>
    </TableRow>
  );
}

interface TableProps {
  items: ReceivableBalanceHistoryListItem[];
}

export function ReceivableBalanceHistoryTable({ items }: TableProps) {
  const { searchParams, patch } = useUrlQueryParams();
  const expandedId = searchParams.get('expanded');

  function toggleExpanded(id: string) {
    patch((next) => {
      if (next.get('expanded') === id) {
        next.delete('expanded');
      } else {
        next.set('expanded', id);
      }
    });
  }

  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table className="xl:table-gutter">
        <TableHeader className="max-xl:hidden">
          <TableRow>
            <TableHead>Thời điểm</TableHead>
            <TableHead>Mã hóa đơn</TableHead>
            <TableHead>Khách hàng</TableHead>
            <TableHead>Trạng thái</TableHead>
            <TableHead>Số dư còn lại</TableHead>
            <TableHead>Nguồn thay đổi</TableHead>
            <TableHead className="xl:max-2xl:hidden">Tác nhân</TableHead>
            <TableHead>
              <span className="sr-only">Chi tiết</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const actorText = item.actorType
              ? `${ACTOR_LABELS[item.actorType] ?? 'Tác nhân khác'}${
                  item.actorDisplayName ? ` (${item.actorDisplayName})` : ''
                }`
              : 'Không rõ';

            return (
              <Fragment key={item.id}>
                {/* Below xl: timestamp / balance as an unlabelled title line,
                  then the five secondary fields with breathing room between
                  them. A label on all eight fields stacked into a 309px card
                  with 8px between rows, so each label sat on the value above
                  it — /exceptions and /customers give the title line no label
                  for the same reason. */}
                <TableRow className="min-[880px]:max-xl:grid-cols-3 align-middle max-xl:grid max-xl:grid-cols-[minmax(0,1fr)_auto] max-xl:items-center max-xl:gap-x-3 max-xl:gap-y-3 max-xl:border-b-0 max-xl:border-t max-xl:px-4 max-xl:py-4">
                  <TableCell className="max-xl:col-start-1 max-xl:row-start-1 max-xl:p-0 max-xl:text-sm max-xl:text-muted-foreground max-xl:whitespace-nowrap">
                    {formatDateTime(item.effectiveAt)}
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:col-span-1 min-[880px]:max-xl:col-start-1 max-w-40 2xl:max-w-48 min-[112.5rem]:max-w-72 max-xl:col-span-2 max-xl:col-start-1 max-xl:row-start-2 max-xl:max-w-none max-xl:p-0 max-xl:text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground xl:hidden">
                      Mã hóa đơn
                    </span>
                    <TruncatedText
                      className="block max-w-40 2xl:max-w-48 min-[112.5rem]:max-w-72 truncate max-xl:max-w-none max-xl:whitespace-normal max-xl:break-words"
                      value={item.invoiceNumber}
                    >
                      {item.invoiceNumber ?? 'Khoản phải thu'}
                    </TruncatedText>
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:col-span-1 min-[880px]:max-xl:col-start-2 min-[880px]:max-xl:row-start-2 max-w-40 2xl:max-w-48 min-[112.5rem]:max-w-72 max-xl:col-span-2 max-xl:col-start-1 max-xl:row-start-3 max-xl:max-w-none max-xl:p-0 max-xl:text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground xl:hidden">
                      Khách hàng
                    </span>
                    <TruncatedText
                      // `truncate` stops a table cell spilling into the next
                      // column. On a card the cell owns the full width, so the
                      // same class hides whole words ("…Nông nghiệp Đ...") with
                      // no way to read them. Below xl there is room to wrap.
                      className="block max-w-40 2xl:max-w-48 min-[112.5rem]:max-w-72 truncate max-xl:max-w-none max-xl:whitespace-normal max-xl:break-words"
                      value={item.customerName}
                    >
                      {item.customerName ?? 'Chưa có tên khách hàng'}
                    </TruncatedText>
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:col-start-3 min-[880px]:max-xl:row-start-2 max-xl:col-start-1 max-xl:row-start-4 max-xl:p-0 max-xl:text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground xl:hidden">
                      Trạng thái
                    </span>
                    <ReceivableStatusBadge status={item.status} />
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:col-start-3 tabular-nums font-semibold max-xl:col-start-2 max-xl:row-start-1 max-xl:min-w-0 max-xl:max-w-[45vw] max-xl:p-0 max-xl:text-right max-xl:text-base max-xl:break-all">
                    {formatVND(item.remainingAmount)}
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:row-start-3 max-xl:col-start-1 max-xl:row-start-5 max-xl:p-0 max-xl:text-sm">
                    <span className="mb-1 block text-xs text-muted-foreground xl:hidden">
                      Nguồn thay đổi
                    </span>
                    {CHANGE_SOURCE_LABELS[item.changeSource] ??
                      'Nguồn thay đổi khác'}
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:row-start-3 min-[880px]:max-xl:text-left xl:max-2xl:hidden max-xl:col-start-2 max-xl:row-start-5 max-xl:p-0 max-xl:text-sm max-xl:text-right max-md:col-span-2 max-md:col-start-1 max-md:row-start-6 max-md:text-left">
                    <span className="mb-1 block text-xs text-muted-foreground xl:hidden">
                      Tác nhân
                    </span>
                    <div className="min-w-0 max-w-40 max-xl:max-w-none">
                      <TruncatedText
                        value={actorText}
                        className="block truncate max-xl:whitespace-normal max-xl:break-words"
                      >
                        {actorText}
                      </TruncatedText>
                    </div>
                  </TableCell>
                  <TableCell className="min-[880px]:max-xl:col-span-1 min-[880px]:max-xl:col-start-3 min-[880px]:max-xl:row-start-3 min-[880px]:max-xl:self-end min-[880px]:max-xl:justify-self-end max-xl:col-span-2 max-xl:col-start-1 max-xl:row-start-6 max-md:row-start-7 max-xl:p-0">
                    {/* No "Chi tiết" label here: the button below already says
                      it, so the label rendered the word twice in a row. */}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-expanded={expandedId === item.id}
                      onClick={() => toggleExpanded(item.id)}
                    >
                      Chi tiết
                    </Button>
                  </TableCell>
                </TableRow>
                {expandedId === item.id && <DetailRow item={item} />}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

export function ReceivableBalanceHistoryEmpty() {
  return (
    <EmptyState
      density="compact"
      icon={History}
      title="Chưa có thay đổi nào trong khoảng thời gian này."
      description="Điều chỉnh bộ lọc hoặc chọn khoảng thời gian khác để xem lịch sử."
    />
  );
}
