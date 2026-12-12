import { History } from 'lucide-react';
import { EmptyState } from '@/components/layout/empty-state';
import { TruncatedText } from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getReceivableDisplayName } from '@/features/receivables/receivable-label';
import { formatDateTime } from '@/lib/format';
import type { ReminderExecution } from '../types';

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Đang chờ',
  SENT: 'Đã gửi',
  FAILED: 'Thất bại',
  SKIPPED: 'Đã bỏ qua',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? 'Trạng thái khác';
}

export function ExecutionsTable({
  executions,
}: {
  executions: ReminderExecution[];
}) {
  if (executions.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="Chưa có lần thực thi nào"
        description="Lịch sử gửi email nhắc sẽ xuất hiện tại đây."
        density="compact"
      />
    );
  }

  return (
    <Table>
      <TableHeader className="max-md:hidden">
        <TableRow>
          <TableHead>Khoản phải thu</TableHead>
          <TableHead>Kênh</TableHead>
          <TableHead>Trạng thái</TableHead>
          <TableHead>Thời điểm gửi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {executions.map((execution) => {
          const receivableLabel = execution.customerName
            ? `${getReceivableDisplayName(execution.invoiceNumber)} — ${execution.customerName}`
            : getReceivableDisplayName(execution.invoiceNumber);

          return (
            // Below md: receivable as the title line with the status badge
            // opposite, channel + sent time as labelled secondary fields —
            // the same card pattern as the other list tables, instead of a
            // squeezed table the user must swipe sideways to read.
            <TableRow
              key={execution.id}
              className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:border-b-0 max-md:border-t max-md:px-1 max-md:py-3"
            >
              <TableCell className="max-w-64 font-medium max-md:col-start-1 max-md:row-start-1 max-md:max-w-none max-md:p-0">
                <TruncatedText
                  className="block min-w-0 truncate max-md:whitespace-normal max-md:break-words"
                  value={receivableLabel}
                >
                  {receivableLabel}
                </TruncatedText>
              </TableCell>
              <TableCell className="max-md:col-start-1 max-md:row-start-2 max-md:p-0 max-md:text-sm max-md:text-muted-foreground">
                <span className="mb-1 block text-xs md:hidden">Kênh</span>
                Email
              </TableCell>
              <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:p-0 max-md:justify-self-end">
                <Badge
                  variant={
                    execution.status === 'SENT'
                      ? 'default'
                      : execution.status === 'FAILED'
                        ? 'destructive'
                        : 'outline'
                  }
                  className={
                    execution.status === 'SENT'
                      ? 'bg-success text-success-foreground'
                      : execution.status === 'PENDING'
                        ? 'border-warning/40 bg-warning/10 text-warning-strong'
                        : undefined
                  }
                >
                  {statusLabel(execution.status)}
                </Badge>
              </TableCell>
              <TableCell className="max-md:col-start-2 max-md:row-start-2 max-md:p-0 max-md:text-sm max-md:text-muted-foreground max-md:text-right">
                <span className="mb-1 block text-xs md:hidden text-right">
                  Thời điểm gửi
                </span>
                {execution.sentAt ? formatDateTime(execution.sentAt) : '—'}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
