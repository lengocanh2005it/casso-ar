import {
  StatusBadge,
  type StatusBadgeTone,
} from '@/components/ui/status-badge';
import type { ReceivableStatus } from '@/features/receivables/types';

// Single source for status wording: list, detail, filters and balance history.
export const RECEIVABLE_STATUS_LABELS: Record<ReceivableStatus, string> = {
  DRAFT: 'Nháp',
  OPEN: 'Đang thu',
  PARTIALLY_PAID: 'Đã trả một phần',
  PAID: 'Đã thu đủ',
  WRITTEN_OFF: 'Đã xóa nợ',
  CANCELLED: 'Đã hủy',
};

const TONES: Record<ReceivableStatus, StatusBadgeTone> = {
  DRAFT: 'neutral',
  OPEN: 'info',
  PARTIALLY_PAID: 'warning',
  PAID: 'success',
  WRITTEN_OFF: 'danger',
  CANCELLED: 'neutral',
};

export function ReceivableStatusBadge({
  status,
}: {
  status: ReceivableStatus;
}) {
  return (
    <StatusBadge
      label={RECEIVABLE_STATUS_LABELS[status]}
      tone={TONES[status]}
    />
  );
}
