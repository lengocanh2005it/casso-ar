import { History } from 'lucide-react';
import { EmptyState } from '@/components/layout/empty-state';
import {
  TruncatedText,
  TWO_LINES_BELOW_DESKTOP,
} from '@/components/shared/truncated-text';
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
import { cn } from '@/lib/utils';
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
      <TableHeader className="max-lg:hidden">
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
            // Below lg: receivable as the title line with the status badge
            // opposite, channel + sent time as labelled secondary fields —
            // the same card pattern as the other list tables, instead of a
            // squeezed table the user must swipe sideways to read.
            <TableRow
              key={execution.id}
              className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-1.5 max-lg:border-b-0 max-lg:border-t max-lg:px-1 max-lg:py-3"
            >
              <TableCell className="max-w-64 font-medium max-lg:col-start-1 max-lg:row-start-1 max-lg:max-w-none max-lg:p-0 max-sm:col-end-3">
                <TruncatedText
                  className={cn(
                    'block min-w-0 truncate',
                    TWO_LINES_BELOW_DESKTOP,
                  )}
                  value={receivableLabel}
                >
                  {receivableLabel}
                </TruncatedText>
              </TableCell>
              <TableCell className="max-lg:col-start-1 max-lg:row-start-2 max-lg:p-0 max-lg:text-sm max-lg:text-muted-foreground max-sm:hidden">
                <span className="mb-1 block text-xs lg:hidden">Kênh</span>
                Email
              </TableCell>
              <TableCell className="max-lg:col-start-2 max-lg:row-start-1 max-lg:p-0 max-lg:justify-self-end max-sm:col-start-1 max-sm:row-start-2 max-sm:justify-self-start">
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
              <TableCell className="max-lg:col-start-2 max-lg:row-start-2 max-lg:p-0 max-lg:text-sm max-lg:text-muted-foreground max-lg:text-right max-sm:row-start-2 max-sm:self-center">
                <span className="mb-1 block text-xs lg:hidden text-right max-sm:hidden">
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
