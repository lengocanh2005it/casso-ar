import { CreditCard, History, Receipt, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '@/components/layout/back-link';
import { EmptyState } from '@/components/layout/empty-state';
import { PageHeading } from '@/components/layout/page-heading';
import { ReceivableStatusBadge } from '@/components/receivable-status-badge';
import {
  TruncatedText,
  TWO_LINES_BELOW_DESKTOP,
} from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { QueryError } from '@/components/ui/query-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useReceivables } from '@/features/receivables/api/use-receivables';
import { getReceivableDisplayName } from '@/features/receivables/receivable-label';
import {
  formatCount,
  formatDate,
  formatDateTime,
  formatVND,
} from '@/lib/format';
import { cn } from '@/lib/utils';
import type { CustomerCredits } from '../api/customers-api';
import {
  useCustomer,
  useCustomerCredits,
  useCustomerTimeline,
} from '../api/use-customers';
import { AllocateCreditDialog } from '../components/allocate-credit-dialog';
import { CustomerBankAccountsCard } from '../components/customer-bank-accounts-card';
import { CustomerTimeline } from '../components/customer-timeline';

export function CustomerDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const customerQuery = useCustomer(id);
  const timelineQuery = useCustomerTimeline(id);
  const creditsQuery = useCustomerCredits(id);
  const receivablesQuery = useReceivables({ customerId: id }, 1, 100);
  const [selectedPayment, setSelectedPayment] = useState<
    CustomerCredits['items'][number] | null
  >(null);

  if (customerQuery.isPending) {
    return (
      <div className="space-y-5">
        <BackLink to="/customers">Khách hàng</BackLink>
        <PageHeading
          eyebrow="HỒ SƠ KHÁCH HÀNG"
          title="Khách hàng"
          icon={Users}
          tone="info"
        />
        <div
          role="status"
          aria-label="Đang tải thông tin khách hàng"
          className="space-y-5"
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Skeleton className="h-56 w-full xl:col-span-2" />
            <Skeleton className="h-56 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (customerQuery.isError || !customerQuery.data) {
    return (
      <div className="space-y-3">
        <BackLink to="/customers">Khách hàng</BackLink>
        <PageHeading
          eyebrow="HỒ SƠ KHÁCH HÀNG"
          title="Khách hàng"
          icon={Users}
          tone="info"
        />
        <QueryError
          framed
          message="Không thể tải thông tin khách hàng."
          onRetry={() => void customerQuery.refetch()}
          isRetrying={customerQuery.isFetching}
        />
      </div>
    );
  }

  const customer = customerQuery.data;

  const creditsCard = (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CreditCard aria-hidden="true" className="size-4 text-info" />
          <CardTitle>Số dư tín dụng</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm wrap-anywhere">
        {creditsQuery.isPending && <Skeleton className="h-24 w-full" />}
        {creditsQuery.isError && (
          <QueryError
            message="Không thể tải số dư tín dụng."
            onRetry={() => void creditsQuery.refetch()}
            isRetrying={creditsQuery.isFetching}
          />
        )}
        {creditsQuery.data && (
          <>
            <p>
              Số dư khả dụng:{' '}
              <strong className="tabular-nums">
                {formatVND(creditsQuery.data.totalAvailableAmount)}
              </strong>
            </p>
            <p className="text-muted-foreground">
              {creditsQuery.data.items.length} khoản thanh toán chưa phân bổ
            </p>
            {creditsQuery.data.items.length > 0 ? (
              <ul className="space-y-2 pt-2">
                {creditsQuery.data.items.map((payment) => (
                  <li
                    key={payment.paymentId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                  >
                    <div className="min-w-0">
                      <TruncatedText
                        className={cn(
                          'block min-w-0 truncate font-medium',
                          TWO_LINES_BELOW_DESKTOP,
                        )}
                        value={payment.payerName || 'Khoản thanh toán'}
                      >
                        {payment.payerName || 'Khoản thanh toán'}
                      </TruncatedText>
                      <p className="text-xs text-muted-foreground">
                        Chưa phân bổ: {formatVND(payment.unallocatedAmount)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Phân bổ ${payment.paymentId}`}
                      onClick={() => setSelectedPayment(payment)}
                    >
                      Phân bổ
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                density="compact"
                icon={CreditCard}
                title="Chưa có khoản thanh toán chưa phân bổ"
                description="Các khoản thanh toán chờ phân bổ sẽ hiển thị tại đây."
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );

  const receivablesCard = (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Receipt aria-hidden="true" className="size-4 text-primary" />
          <CardTitle>Khoản phải thu</CardTitle>
        </div>
        {receivablesQuery.data && receivablesQuery.data.total > 0 && (
          <CardDescription>
            {formatCount(receivablesQuery.data.total)} khoản phải thu
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {receivablesQuery.isPending && <Skeleton className="h-24 w-full" />}
        {receivablesQuery.isError && (
          <QueryError
            message="Không thể tải khoản phải thu."
            onRetry={() => void receivablesQuery.refetch()}
            isRetrying={receivablesQuery.isFetching}
          />
        )}
        {receivablesQuery.data &&
          (receivablesQuery.data.items.length > 0 ? (
            <ul className="divide-y overflow-hidden rounded-lg border border-border/70">
              {receivablesQuery.data.items.slice(0, 5).map((receivable) => (
                <li
                  key={receivable.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 basis-40 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/receivables/${receivable.id}`}
                        className={
                          receivable.invoiceNumber
                            ? 'inline-flex min-h-6 min-w-0 items-center rounded-sm font-medium wrap-anywhere text-primary pointer-hover:hover:underline max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                            : 'inline-flex min-h-6 min-w-0 items-center rounded-sm font-medium wrap-anywhere text-muted-foreground pointer-hover:hover:underline max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                        }
                      >
                        {getReceivableDisplayName(receivable.invoiceNumber)}
                      </Link>
                      <ReceivableStatusBadge status={receivable.status} />
                    </div>
                    <p
                      className={
                        receivable.isOverdue
                          ? 'text-xs font-medium text-destructive'
                          : 'text-xs text-muted-foreground'
                      }
                    >
                      Hạn {formatDate(receivable.dueDate)}
                    </p>
                  </div>
                  <div className="ml-auto min-w-0 max-w-full text-right wrap-anywhere">
                    <p className="text-xs text-muted-foreground">Còn lại</p>
                    <p className="font-semibold tabular-nums">
                      {formatVND(receivable.remainingAmount)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              density="compact"
              icon={Receipt}
              title="Chưa có khoản phải thu"
              description="Các khoản công nợ của khách hàng sẽ hiển thị tại đây."
            />
          ))}
        {receivablesQuery.data && receivablesQuery.data.total > 5 && (
          <Link
            to={`/receivables?customerId=${encodeURIComponent(id)}`}
            className="inline-flex min-h-6 items-center rounded-sm font-medium text-primary pointer-hover:hover:underline max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Xem tất cả {formatCount(receivablesQuery.data.total)} khoản →
          </Link>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <BackLink to="/customers">Khách hàng</BackLink>
        <PageHeading
          eyebrow="HỒ SƠ KHÁCH HÀNG"
          title={customer.name}
          icon={Users}
          tone="info"
        />
      </div>
      {/* md: is viewport-based, and the 256px sidebar leaves each of these
          cards ~220px at 768px, too narrow for a two-column meta grid. */}
      <div className="@container">
        <div className="grid gap-4 @3xl:grid-cols-2">
          <Card className="@container">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Users aria-hidden="true" className="size-4 text-info" />
                <CardTitle>Thông tin liên hệ</CardTitle>
              </div>
            </CardHeader>
            {/* Container query, not sm: at 1024px this card is only ~350px wide
              and a viewport-based 2-column grid truncates email and amounts. */}
            <CardContent className="grid gap-x-4 gap-y-3 text-sm @min-[28rem]:grid-cols-2">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Email</p>
                <TruncatedText
                  value={customer.email}
                  className={cn('mt-1 block truncate', TWO_LINES_BELOW_DESKTOP)}
                >
                  {customer.email ?? '—'}
                </TruncatedText>
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Số điện thoại</p>
                <TruncatedText
                  value={customer.phone}
                  className={cn('mt-1 block truncate', TWO_LINES_BELOW_DESKTOP)}
                >
                  {customer.phone ?? '—'}
                </TruncatedText>
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">Mã số thuế</p>
                <TruncatedText
                  value={customer.taxCode}
                  className={cn('mt-1 block truncate', TWO_LINES_BELOW_DESKTOP)}
                >
                  {customer.taxCode ?? '—'}
                </TruncatedText>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Ngày tạo</p>
                <p className="mt-1">{formatDateTime(customer.createdAt)}</p>
              </div>
            </CardContent>
          </Card>
          <Card className="@container">
            <CardHeader>
              <div className="flex items-center gap-2">
                <CreditCard
                  aria-hidden="true"
                  className="size-4 text-primary"
                />
                <CardTitle>Điều khoản công nợ</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="grid gap-x-4 gap-y-3 text-sm @min-[28rem]:grid-cols-3">
              <div>
                <p className="text-xs text-muted-foreground">Hạn thanh toán</p>
                <Badge variant="outline" className="mt-1">
                  {customer.defaultPaymentTermDays} ngày
                </Badge>
              </div>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  Hạn mức tín dụng
                </p>
                <p className="mt-1 wrap-anywhere">
                  {customer.creditLimit === null
                    ? 'Không giới hạn'
                    : formatVND(customer.creditLimit)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Mức ưu tiên</p>
                <p className="mt-1">{customer.priority ?? '—'}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      {/* Split into 3 columns only from xl: below that the 256px sidebar
          leaves ~700px, i.e. 224px per column — too narrow to read. */}
      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="grid gap-4 xl:col-span-2">
          {receivablesCard}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <History aria-hidden="true" className="size-4 text-success" />
                <CardTitle>Lịch sử hoạt động</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              {timelineQuery.isPending && <Skeleton className="h-24 w-full" />}
              {timelineQuery.isError && (
                <QueryError
                  message="Không thể tải lịch sử hoạt động."
                  onRetry={() => void timelineQuery.refetch()}
                  isRetrying={timelineQuery.isFetching}
                />
              )}
              {timelineQuery.data && (
                <CustomerTimeline items={timelineQuery.data.items} />
              )}
            </CardContent>
          </Card>
        </div>
        <div className="grid gap-4">
          {creditsCard}
          <CustomerBankAccountsCard customerId={id} />
        </div>
      </div>
      {selectedPayment && (
        <AllocateCreditDialog
          payment={selectedPayment}
          receivables={receivablesQuery.data?.items ?? []}
          open
          onOpenChange={(open) => {
            if (!open) {
              setSelectedPayment(null);
            }
          }}
        />
      )}
    </div>
  );
}
