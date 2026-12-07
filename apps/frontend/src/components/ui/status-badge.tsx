import { Badge } from '@/components/ui/badge';

export type StatusBadgeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'danger';

const TONE_CLASSES: Record<StatusBadgeTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-info/10 text-info-strong',
  success: 'bg-success/10 text-success-strong',
  warning: 'bg-warning/10 text-warning-strong',
  danger: 'bg-destructive/10 text-destructive',
};

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone: StatusBadgeTone;
}) {
  return <Badge className={TONE_CLASSES[tone]}>{label}</Badge>;
}
