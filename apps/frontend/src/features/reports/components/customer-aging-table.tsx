import { InitialsAvatar } from '@/components/shared/initials-avatar';
import { TruncatedName } from '@/components/shared/truncated-text';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { STICKY_EDGE } from '@/lib/chart';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AgingBucket, CustomerAgingPage } from '../types';
import {
  AGING_BUCKET_LABELS,
  AGING_BUCKET_ORDER,
} from './customer-aging-filters';

// Overdue buckets get a severity tone so the eye lands on what needs
// attention; NOT_DUE carries no tone since it isn't a problem to flag.
const BUCKET_TONE: Record<AgingBucket, string> = {
  NOT_DUE: '',
  OVERDUE_1_7: 'text-warning-strong',
  OVERDUE_8_30: 'text-warning-strong',
  OVERDUE_31_60: 'text-destructive',
  OVERDUE_60_PLUS: 'text-destructive font-semibold',
};

// Seven money columns need ~1070px at full size. Down to 54rem the table stays
// comparable across customers by tightening up: smaller figures, less padding,
// no avatar. Narrower than that, each row becomes a card: customer, then the
// buckets — three or five to a line with the total beside the name, or one
// label/value list ending in the total on a phone.
const COMPACT_TABLE =
  '@min-[54rem]:@max-[66.75rem]:text-xs @min-[54rem]:@max-[66.75rem]:[&_td]:px-1.5 @min-[54rem]:@max-[66.75rem]:[&_th]:px-1.5 @min-[54rem]:@max-[66.75rem]:[&_tr>:first-child]:pl-3 @min-[54rem]:@max-[66.75rem]:[&_tr>:last-child]:pr-3';
const CARD_ROW =
  '@max-[54rem]:grid @max-[54rem]:items-center @max-[54rem]:gap-x-3 @max-[54rem]:gap-y-3 @max-[54rem]:border-b-0 @max-[54rem]:border-t @max-[54rem]:px-3 @max-[54rem]:py-4 @max-xl:grid-cols-1 @xl:@max-[54rem]:grid-cols-3 @3xl:@max-[54rem]:grid-cols-5';

export function CustomerAgingTable({ page }: { page: CustomerAgingPage }) {
  return (
    <div className="@container">
      <Table className={COMPACT_TABLE}>
        <TableHeader className="@max-[54rem]:hidden">
          <TableRow>
            <TableHead>Khách hàng</TableHead>
            {AGING_BUCKET_ORDER.map((bucket) => (
              <TableHead
                key={bucket}
                className="min-w-24 text-right leading-tight whitespace-normal"
              >
                {AGING_BUCKET_LABELS[bucket]}
              </TableHead>
            ))}
            <TableHead
              className={cn(
                'sticky right-0 border-l bg-muted text-right @max-[54rem]:static @max-[54rem]:shadow-none',
                STICKY_EDGE,
              )}
            >
              Tổng còn lại
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {page.items.map((row) => (
            <TableRow key={row.customerId} className={CARD_ROW}>
              <TableCell className="max-w-56 2xl:max-w-80 @max-[54rem]:max-w-none @xl:@max-[54rem]:row-start-1 @xl:@max-3xl:col-span-2 @3xl:@max-[54rem]:col-span-4 @min-[54rem]:@max-[66.75rem]:w-full @min-[54rem]:@max-[66.75rem]:max-w-0">
                <div className="flex min-w-0 items-center gap-2 @max-[54rem]:items-start @min-[54rem]:@max-[66.75rem]:min-w-32">
                  <InitialsAvatar
                    name={row.customerName}
                    size="sm"
                    className="@min-[54rem]:@max-[66.75rem]:hidden"
                  />
                  <div className="min-w-0">
                    <TruncatedName
                      name={row.customerName}
                      className="block @max-[54rem]:whitespace-normal @max-[54rem]:break-words @min-[54rem]:@max-[66.75rem]:line-clamp-2 @min-[54rem]:@max-[66.75rem]:whitespace-normal"
                    />
                    <span className="block truncate text-xs text-muted-foreground tabular-nums">
                      {row.taxCode}
                    </span>
                  </div>
                </div>
              </TableCell>
              {AGING_BUCKET_ORDER.map((bucket) => {
                const amount =
                  row.buckets.find((item) => item.bucket === bucket)
                    ?.totalRemaining ?? '0';
                return (
                  <TableCell
                    key={bucket}
                    className={cn(
                      'text-right whitespace-nowrap tabular-nums @max-[54rem]:flex @max-xl:items-center @max-xl:justify-between @max-xl:gap-3 @max-[54rem]:min-w-0 @max-[54rem]:whitespace-normal @max-[54rem]:break-all @xl:@max-[54rem]:flex-col @xl:@max-[54rem]:items-start',
                      amount === '0'
                        ? 'text-muted-foreground'
                        : BUCKET_TONE[bucket],
                    )}
                  >
                    <span className="hidden @max-[54rem]:block @max-[54rem]:text-xs @max-[54rem]:text-muted-foreground">
                      {AGING_BUCKET_LABELS[bucket]}
                    </span>
                    <span className="@max-[54rem]:min-w-0 @max-[54rem]:break-all">
                      {formatVND(amount)}
                    </span>
                  </TableCell>
                );
              })}
              <TableCell
                className={cn(
                  // STICKY_EDGE paints a left-edge shadow, which only means
                  // something while the column is pinned.
                  'sticky right-0 border-l bg-card text-right font-semibold whitespace-nowrap tabular-nums @max-[54rem]:static @xl:@max-[54rem]:row-start-1 @max-[54rem]:border-l-0 @max-[54rem]:bg-transparent @max-[54rem]:pl-0 @max-[54rem]:shadow-none @max-xl:flex @max-xl:items-center @max-xl:justify-between @max-xl:gap-3 @max-[54rem]:min-w-0 @max-[54rem]:whitespace-normal @max-[54rem]:break-all @xl:@max-3xl:col-start-3 @3xl:@max-[54rem]:col-start-5',
                  STICKY_EDGE,
                )}
              >
                <span className="hidden @max-xl:block @max-xl:text-xs @max-xl:font-normal @max-xl:text-muted-foreground">
                  Tổng còn lại
                </span>
                <span className="@max-[54rem]:min-w-0">
                  {formatVND(row.totalRemaining)}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
