import { SearchX, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/layout/empty-state';
import { InitialsAvatar } from '@/components/shared/initials-avatar';
import { TruncatedName } from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { Customer } from '@/features/customers/types';
import { formatDateTime } from '@/lib/format';

export function CustomerTable({
  customers,
  isFiltered = false,
  canImport = false,
}: {
  customers: Customer[];
  isFiltered?: boolean;
  canImport?: boolean;
}) {
  if (customers.length === 0) {
    return isFiltered ? (
      <EmptyState
        density="compact"
        icon={SearchX}
        title="Chưa có khách hàng phù hợp"
        description="Thử thay đổi từ khóa hoặc bộ lọc để xem thêm kết quả."
      />
    ) : (
      <EmptyState
        density="compact"
        icon={Users}
        title="Chưa có khách hàng nào"
        description="Khách hàng được tạo tự động khi bạn nhập hóa đơn từ file."
        action={
          canImport ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/receivables">Nhập hóa đơn</Link>
            </Button>
          ) : undefined
        }
      />
    );
  }

  // Cards below lg: beside the sidebar there is too little width for four
  // columns before that.
  return (
    <Table className="lg:table-fixed">
      <TableHeader className="max-lg:hidden">
        <TableRow>
          <TableHead className="lg:w-[38%]">Tên khách hàng</TableHead>
          <TableHead className="lg:w-[22%]">Mã số thuế</TableHead>
          <TableHead className="lg:w-[18%] lg:whitespace-normal">
            Điều khoản thanh toán
          </TableHead>
          <TableHead className="lg:w-[22%]">Ngày tạo</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {customers.map((customer) => (
          <TableRow
            key={customer.id}
            className="motion-safe:animate-fade-up motion-reduce:animate-none max-lg:my-1 max-lg:rounded-lg max-lg:bg-background max-lg:shadow-card max-lg:border-0 max-lg:ring-1 max-lg:ring-inset max-lg:ring-border max-lg:grid max-lg:grid-cols-[auto_minmax(0,1fr)] max-lg:gap-x-3 max-lg:gap-y-1 max-lg:px-3 max-lg:py-2"
          >
            <TableCell className="max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-1 max-lg:p-0">
              <div className="flex min-w-0 items-center gap-2">
                <InitialsAvatar name={customer.name} size="sm" />
                <Link
                  to={`/customers/${customer.id}`}
                  className="inline-flex min-h-6 min-w-0 items-center rounded-sm font-medium text-primary pointer-hover:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <TruncatedName name={customer.name} />
                </Link>
              </div>
            </TableCell>
            <TableCell className="max-w-48 break-words lg:max-w-none max-lg:col-start-1 max-lg:row-start-2 max-lg:p-0 max-lg:text-xs">
              <span className="mb-0.5 block text-muted-foreground lg:hidden">
                Mã số thuế
              </span>
              {customer.taxCode ?? '—'}
            </TableCell>
            <TableCell className="max-lg:col-start-2 max-lg:row-start-2 max-lg:p-0 max-lg:text-right max-lg:text-xs">
              <span className="mb-0.5 block text-muted-foreground lg:hidden">
                Điều khoản thanh toán
              </span>
              <Badge variant="outline">
                {customer.defaultPaymentTermDays} ngày
              </Badge>
            </TableCell>
            <TableCell className="lg:whitespace-normal max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-3 max-lg:p-0 max-lg:text-xs max-lg:text-muted-foreground">
              <span className="mr-1 lg:hidden">Ngày tạo:</span>
              {formatDateTime(customer.createdAt)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
