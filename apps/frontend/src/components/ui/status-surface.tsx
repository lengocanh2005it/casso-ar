import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';
import type { StatusBadgeTone } from './status-badge';

const TONE_CLASSES: Record<StatusBadgeTone, string> = {
  neutral: 'border-border bg-muted/20 text-muted-foreground',
  info: 'border-info/30 bg-info/10 text-info-strong',
  success: 'border-success/30 bg-success/10 text-success-strong',
  warning: 'border-warning/30 bg-warning/10 text-warning-strong',
  danger: 'border-destructive/30 bg-destructive/10 text-destructive-strong',
};

export function StatusSurface({
  tone,
  className,
  ...props
}: ComponentProps<'div'> & { tone: StatusBadgeTone }) {
  return (
    <div
      className={cn(
        'rounded-lg border p-3 text-sm',
        TONE_CLASSES[tone],
        className,
      )}
      {...props}
    />
  );
}
