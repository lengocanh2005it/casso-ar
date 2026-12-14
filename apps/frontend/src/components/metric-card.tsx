import type { LucideIcon } from 'lucide-react';
import { TruncatedText } from '@/components/shared/truncated-text';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { breakableAmount, formatVND, formatVNDCompact } from '@/lib/format';

const ICON_COLORS = {
  default: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
} as const;

const BORDER_COLORS = {
  default: 'border-l-primary',
  success: 'border-l-success',
  warning: 'border-l-warning',
  danger: 'border-l-destructive',
} as const;

const LABEL_COLORS = {
  default: 'text-foreground',
  success: 'text-success-strong',
  warning: 'text-warning-strong',
  danger: 'text-destructive',
} as const;

export type MetricCardVariant = keyof typeof ICON_COLORS;

export function MetricCard({
  label,
  description,
  value,
  amount,
  icon: Icon,
  variant = 'default',
  className,
  empty = false,
  loading = false,
}: {
  label: string;
  description: string;
  value: string;
  /** Numeric amounts use compact VND in narrow cards; string amounts stay exact. */
  amount?: number | string;
  icon: LucideIcon;
  variant?: MetricCardVariant;
  className?: string;
  empty?: boolean;
  loading?: boolean;
}) {
  return (
    <Card
      className={`@container border-l-4 ${BORDER_COLORS[variant]} ${empty ? 'border-dashed bg-muted/20' : ''} gap-3 py-4 ${className ?? ''}`}
    >
      <CardHeader className="gap-1.5 pb-1">
        <div className="flex items-center gap-2">
          <Icon
            aria-hidden="true"
            className={`size-4 ${ICON_COLORS[variant]}`}
          />
          <CardTitle className={`text-sm font-medium ${LABEL_COLORS[variant]}`}>
            {label}
          </CardTitle>
        </div>
        <p className="text-xs text-muted-foreground max-sm:hidden">
          {description}
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        {loading ? (
          <Skeleton aria-hidden="true" className="h-7 w-24" />
        ) : empty ? (
          <p className="text-sm text-muted-foreground">Chưa có dữ liệu</p>
        ) : (
          <p
            className={`font-semibold tabular-nums text-foreground @xs:text-2xl ${typeof amount === 'string' ? 'text-lg wrap-anywhere @[15rem]:text-xl' : 'text-xl'}`}
          >
            {typeof amount === 'string' ? (
              breakableAmount(value)
            ) : amount === undefined ? (
              value
            ) : (
              // A VND figure runs long, and these grids put 2 cards per row
              // from 640px and 4 from 1280px — either can leave the amount
              // track narrower than 24px type, which clipped the digits.
              // Stepping the type down only covers so much, so money cards
              // also get a triệu/tỷ abbreviation with the exact figure on
              // hover. Non-money cards (counts, percentages) keep their
              // plain value.
              <TruncatedText value={formatVND(amount)}>
                {formatVNDCompact(amount)}
              </TruncatedText>
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
