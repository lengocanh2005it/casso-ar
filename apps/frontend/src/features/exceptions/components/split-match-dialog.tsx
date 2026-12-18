import { Permission, ReceivableStatus } from '@casso-ar/shared-types';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  TruncatedText,
  TWO_LINES_BELOW_DESKTOP,
} from '@/components/shared/truncated-text';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { createCustomerBankAccount } from '@/features/customers/api/customers-api';
import { useCustomers } from '@/features/customers/api/use-customers';
import { getAllocationErrorMessage } from '@/features/payments/allocation-errors';
import { useReceivables } from '@/features/receivables/api/use-receivables';
import { getReceivableDisplayName } from '@/features/receivables/receivable-label';
import { getApiErrorCode, getApiErrorDetails } from '@/lib/api-client';
import { formatDate, formatVND, parseVndInput } from '@/lib/format';
import { hasPermission } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import {
  useCandidates,
  useCombinationSuggestions,
  useMarkPrepaid,
  useSkipTransaction,
  useSplitMatch,
} from '../api/use-exceptions';
import type {
  AiRecommendation,
  BankTransaction,
  Payer,
  ReceivableCombinationGroup,
} from '../types';

function AiRecommendationNotice({
  recommendation,
}: {
  recommendation: AiRecommendation | null | undefined;
}) {
  if (recommendation?.status === 'SUCCEEDED' && recommendation.isCurrent) {
    const confidenceLabel =
      (recommendation.confidence ?? 0) >= 80 ? 'Cao' : 'Vừa';
    return (
      <div className="space-y-1 rounded-lg border border-primary/20 bg-primary/5 p-3">
        <Badge variant="secondary">Gợi ý AI · {confidenceLabel}</Badge>
        {recommendation.reason && (
          <p className="text-sm text-muted-foreground">
            {recommendation.reason}
          </p>
        )}
      </div>
    );
  }
  return <p className="text-sm text-muted-foreground">AI không có gợi ý</p>;
}

// ponytail: the list endpoint's max page. A customer with more open
// receivables than this would need its own paging in the picker.
const MANUAL_PICK_LIMIT = 100;

async function rememberPayerAccount(
  customerId: string,
  customerName: string | null,
  accountNumber: string,
): Promise<void> {
  try {
    await createCustomerBankAccount(customerId, { accountNumber });
    toast.success(
      `Đã ghi nhớ tài khoản người chuyển${
        customerName ? ` cho ${customerName}` : ''
      }.`,
    );
  } catch (error) {
    const code = getApiErrorCode(error);
    if (code === 'CONFLICT') {
      const names = getApiErrorDetails(error)?.linkedCustomerNames;
      if (Array.isArray(names) && names.length > 0) {
        toast.warning(
          `Tài khoản này đang liên kết với ${names.join(', ')}. Chưa ghi nhớ.`,
        );
      }
      // A same-customer duplicate means the link already exists — nothing to do.
      return;
    }
    if (code === 'VALIDATION_ERROR') {
      toast.warning('Số tài khoản không hợp lệ, chưa ghi nhớ.');
      return;
    }
    toast.error('Không ghi nhớ được tài khoản người chuyển.');
  }
}

export function SplitMatchDialog({
  tx,
  aiRecommendation,
  payer,
  open,
  onOpenChange,
}: {
  tx: BankTransaction;
  aiRecommendation?: AiRecommendation | null;
  payer?: Payer | null;
  open: boolean;
  onOpenChange: (value: boolean) => void;
}) {
  const { user } = useAuth();
  const {
    data: candidates = [],
    isLoading: candidatesLoading,
    isError: candidatesFailed,
  } = useCandidates(open ? tx.id : '');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [selectedCombination, setSelectedCombination] =
    useState<ReceivableCombinationGroup | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [allocationError, setAllocationError] = useState<string | null>(null);
  const [rememberPayer, setRememberPayer] = useState(true);
  const { data: customerPage } = useCustomers(
    customerSearch,
    1,
    open && customerSearch.trim().length > 0,
  );
  const splitMatch = useSplitMatch();
  const skip = useSkipTransaction();
  const prepaid = useMarkPrepaid();

  useEffect(() => {
    if (open) {
      setAmounts({});
      setSelectedCombination(null);
      setCustomerSearch('');
      setSelectedCustomerId('');
      setAllocationError(null);
      setRememberPayer(true);
    }
  }, [open]);

  const sortedCandidates = useMemo(
    () => [...candidates].sort((a, b) => b.totalScore - a.totalScore),
    [candidates],
  );
  // An UNMATCHED transaction stores no candidates at all, so the reviewer
  // picks the customer first and allocates against their open receivables.
  // Only a *settled empty* candidate list means that: a failed request must
  // not masquerade as "no suggestions".
  const needsManualPick =
    !candidatesLoading && !candidatesFailed && sortedCandidates.length === 0;
  const candidateCustomerIds = [
    ...new Set(sortedCandidates.map((candidate) => candidate.customerId)),
  ];
  const systemCustomerIds =
    candidatesLoading || candidatesFailed
      ? []
      : [
          ...new Set([
            ...candidateCustomerIds,
            ...(payer?.linkedCustomers.map((customer) => customer.customerId) ??
              []),
          ]),
        ];
  const combinationCustomerId =
    selectedCustomerId ||
    (systemCustomerIds.length === 1 ? systemCustomerIds[0] : '');
  const {
    data: combinationSuggestions,
    isLoading: combinationsLoading,
    isError: combinationsFailed,
  } = useCombinationSuggestions(open ? tx.id : '', combinationCustomerId);
  // Ask the server for the open statuses rather than fetching one capped page
  // and narrowing it here: a customer with many closed receivables would fill
  // the page with rows that can never be allocated to.
  const manualPickEnabled =
    open && needsManualPick && selectedCustomerId.length > 0;
  const { data: openPage, isError: openFailed } = useReceivables(
    { customerId: selectedCustomerId, status: ReceivableStatus.OPEN },
    1,
    MANUAL_PICK_LIMIT,
    { enabled: manualPickEnabled },
  );
  const { data: partialPage, isError: partialFailed } = useReceivables(
    {
      customerId: selectedCustomerId,
      status: ReceivableStatus.PARTIALLY_PAID,
    },
    1,
    MANUAL_PICK_LIMIT,
    { enabled: manualPickEnabled },
  );
  const manualPickFailed = manualPickEnabled && (openFailed || partialFailed);
  const manualPickReceivables = useMemo(
    () =>
      needsManualPick && !manualPickFailed
        ? [...(openPage?.items ?? []), ...(partialPage?.items ?? [])].filter(
            (receivable) => receivable.remainingAmount > 0,
          )
        : [],
    [needsManualPick, manualPickFailed, openPage, partialPage],
  );
  const rows = useMemo(
    () =>
      selectedCombination
        ? selectedCombination.receivables.map((receivable) => ({
            ...receivable,
            score: null,
          }))
        : needsManualPick
          ? manualPickReceivables.map((receivable) => ({
              receivableId: receivable.id,
              customerId: receivable.customerId,
              customerName: receivable.customerName ?? null,
              invoiceNumber: receivable.invoiceNumber,
              remainingAmount: receivable.remainingAmount,
              dueDate: receivable.dueDate,
              score: null,
            }))
          : sortedCandidates.map((candidate) => ({
              receivableId: candidate.receivableId,
              customerId: candidate.customerId,
              customerName: candidate.customerName,
              invoiceNumber: candidate.invoiceNumber,
              remainingAmount: candidate.remainingAmount,
              dueDate: candidate.dueDate,
              score: candidate.totalScore,
            })),
    [
      selectedCombination,
      needsManualPick,
      manualPickReceivables,
      sortedCandidates,
    ],
  );
  const allocations = rows
    .filter((row) => parseVndInput(amounts[row.receivableId] ?? '') > 0)
    .map((row) => ({
      receivableId: row.receivableId,
      amount: parseVndInput(amounts[row.receivableId] ?? ''),
    }));
  // Summed from the allocations, not from `amounts`: switching customer in
  // manual-pick mode drops the old rows from `rows` but leaves their amounts
  // behind, and a total the user is not actually sending is a lie.
  const total = allocations.reduce((sum, item) => sum + item.amount, 0);
  const amountsAreIntegers = allocations.every((allocation) =>
    Number.isInteger(allocation.amount),
  );
  const valid =
    total > 0 && total <= tx.amount && amountsAreIntegers && tx.amount > 0;

  const chosenRow = rows.find(
    (row) => parseVndInput(amounts[row.receivableId] ?? '') > 0,
  );
  const chosenCustomerId = chosenRow?.customerId ?? null;
  const chosenCustomerName = chosenRow?.customerName ?? null;
  const accountNumber = tx.counterpartyAccountNumber?.trim() || null;
  const linkedCustomers = payer?.linkedCustomers ?? [];
  const alreadyLinkedToChosen =
    chosenCustomerId !== null &&
    linkedCustomers.some((c) => c.customerId === chosenCustomerId);
  const otherLinkedCustomerNames = linkedCustomers
    .filter((c) => c.customerId !== chosenCustomerId)
    .map((c) => c.customerName);
  const linkedToDifferentCustomer =
    chosenCustomerId !== null &&
    !alreadyLinkedToChosen &&
    otherLinkedCustomerNames.length > 0;
  const showRememberCheckbox = accountNumber !== null && !alreadyLinkedToChosen;
  const customerPickerLabel = needsManualPick
    ? 'Tìm khách hàng để chọn khoản phải thu'
    : 'Tìm khách hàng để gợi ý nhóm hóa đơn hoặc ghi nhận công nợ';

  useEffect(() => {
    if (linkedToDifferentCustomer) {
      setRememberPayer(false);
    }
  }, [linkedToDifferentCustomer]);

  if (!hasPermission(user?.role ?? null, Permission.PAYMENT_ALLOCATE)) {
    return null;
  }

  // The raw provider reference (e.g. "provider-7b2c0530") means nothing to a
  // user — show who the transaction is with when we know it, falling back
  // to the transfer content, and only to the raw id if neither is available.
  const transactionLabel =
    tx.counterpartyName?.trim() ||
    tx.transferContent?.trim() ||
    tx.providerTransactionId;

  function onMatch() {
    if (!valid) {
      setAllocationError(
        `Tổng phân bổ ${formatVND(total)} không được vượt quá số tiền giao dịch ${formatVND(tx.amount)}.`,
      );
      return;
    }
    setAllocationError(null);
    splitMatch.mutate(
      { id: tx.id, allocations, version: tx.version },
      {
        onSuccess: () => {
          // The match is the primary action — close first, then the aside.
          onOpenChange(false);
          if (rememberPayer && chosenCustomerId && accountNumber) {
            void rememberPayerAccount(
              chosenCustomerId,
              chosenCustomerName,
              accountNumber,
            );
          }
        },
        onError: (error) =>
          setAllocationError(getAllocationErrorMessage(error)),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Candidate-heavy transactions grow tall: cap the dialog and scroll the
          body so the title, description and close button stay on screen. */}
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="min-w-0 pr-6 leading-snug">
            Xử lý giao dịch{' '}
            <TruncatedText
              className="inline-block max-w-full truncate align-bottom max-lg:whitespace-normal max-lg:wrap-anywhere"
              value={transactionLabel}
            >
              {transactionLabel}
            </TruncatedText>{' '}
            — {formatVND(tx.amount)}
          </DialogTitle>
          <DialogDescription>
            Xem lại các khoản phải thu gợi ý trước khi phân bổ giao dịch ngân
            hàng này.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
          <AiRecommendationNotice recommendation={aiRecommendation} />
          {payer &&
            (payer.accountNumberMasked || payer.linkedCustomers.length > 0) && (
              <div className="rounded-lg border p-3">
                <p className="text-sm font-medium">Người chuyển khoản</p>
                <p className="text-sm text-muted-foreground">
                  {payer.name || tx.counterpartyName || '—'}
                  {payer.accountNumberMasked && (
                    <span className="ml-2 tabular-nums">
                      {payer.accountNumberMasked}
                    </span>
                  )}
                </p>
                {payer.linkedCustomers.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {payer.linkedCustomers.map((c) => (
                      <Badge
                        key={c.customerId}
                        variant="secondary"
                        // The Badge primitive is already text-xs; the 10px
                        // override made a phone unreadable.
                        className="max-w-full whitespace-normal"
                      >
                        {c.customerName}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            )}
          {showRememberCheckbox && (
            <label
              htmlFor="remember-payer"
              className="flex items-start gap-2 text-sm"
            >
              <Checkbox
                id="remember-payer"
                className="mt-0.5"
                checked={rememberPayer}
                onCheckedChange={(value) => setRememberPayer(value === true)}
                aria-label="Ghi nhớ tài khoản người chuyển cho khách hàng này"
              />
              <span>
                Ghi nhớ tài khoản người chuyển cho khách hàng này
                {linkedToDifferentCustomer && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Tài khoản này đang liên kết với{' '}
                    {otherLinkedCustomerNames.join(', ')}. Bỏ tích để không ghi
                    nhớ.
                  </span>
                )}
              </span>
            </label>
          )}
          <div>
            <p className="text-sm font-medium">Nội dung chuyển khoản</p>
            {tx.transferContent?.trim() ? (
              <p className="break-words text-sm text-muted-foreground">
                {tx.transferContent}
              </p>
            ) : (
              <p className="text-sm italic text-muted-foreground">
                Không có nội dung
              </p>
            )}
          </div>
          {needsManualPick && !selectedCustomerId && (
            <p className="text-sm text-muted-foreground">
              Chưa có gợi ý khớp cho giao dịch này. Hãy chọn khách hàng để xem
              các khoản phải thu còn mở.
            </p>
          )}
          {needsManualPick && manualPickFailed && (
            <p role="alert" className="text-sm text-destructive">
              Không tải được danh sách công nợ của khách hàng này. Vui lòng thử
              lại trước khi quyết định ghi nhận công nợ.
            </p>
          )}
          {needsManualPick &&
            !manualPickFailed &&
            selectedCustomerId &&
            manualPickReceivables.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Khách hàng này không có khoản phải thu còn mở. Hãy ghi nhận công
                nợ nếu đó là tiền trả trước.
              </p>
            )}
          {combinationCustomerId && combinationsLoading && (
            <p className="text-sm text-muted-foreground">
              Đang tìm nhóm hóa đơn khớp chính xác…
            </p>
          )}
          {combinationCustomerId && combinationsFailed && (
            <p role="alert" className="text-sm text-destructive">
              Không tải được gợi ý nhóm hóa đơn. Bạn vẫn có thể phân bổ thủ
              công.
            </p>
          )}
          {combinationSuggestions?.status === 'INCOMPLETE' && (
            <p role="status" className="text-sm text-muted-foreground">
              Chưa thể tìm hết các nhóm hóa đơn trong giới hạn tìm kiếm. Hãy
              chia giao dịch thủ công.
            </p>
          )}
          {combinationSuggestions?.status === 'COMPLETE' &&
            combinationSuggestions.combinations.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Không tìm thấy nhóm hóa đơn khớp chính xác. Bạn vẫn có thể phân
                bổ thủ công.
              </p>
            )}
          {!combinationCustomerId && systemCustomerIds.length > 1 && (
            <p className="text-sm text-muted-foreground">
              Chọn một khách hàng để tìm gợi ý nhóm hóa đơn.
            </p>
          )}
          {combinationSuggestions?.status === 'COMPLETE' &&
            combinationSuggestions.combinations.length > 0 && (
              <section aria-label="Gợi ý nhóm hóa đơn" className="space-y-3">
                <h3 className="text-sm font-medium">
                  Gợi ý nhóm hóa đơn khớp chính xác
                </h3>
                {combinationSuggestions.combinations.map((group, index) => (
                  <div
                    key={group.receivables
                      .map((item) => item.receivableId)
                      .join(':')}
                    className="rounded-lg border p-3"
                  >
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      Nhóm {index + 1}
                    </p>
                    <ul className="mb-3 space-y-1 text-sm">
                      {group.receivables.map((receivable) => (
                        <li key={receivable.receivableId}>
                          {getReceivableDisplayName(receivable.invoiceNumber)}
                          {' · '}
                          {formatVND(receivable.remainingAmount)}
                        </li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={selectedCombination === group}
                      onClick={() => {
                        setSelectedCombination(group);
                        setAmounts(
                          Object.fromEntries(
                            group.receivables.map((item) => [
                              item.receivableId,
                              String(item.remainingAmount),
                            ]),
                          ),
                        );
                        setAllocationError(null);
                      }}
                    >
                      {selectedCombination === group
                        ? 'Đang dùng nhóm này'
                        : 'Dùng nhóm này'}
                    </Button>
                  </div>
                ))}
              </section>
            )}
          {rows.map((row) => {
            const receivableLabel = getReceivableDisplayName(row.invoiceNumber);
            const candidateLabel = row.customerName
              ? `${receivableLabel} — ${row.customerName}`
              : receivableLabel;

            return (
              <div
                key={row.receivableId}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:gap-3"
              >
                {row.score !== null && (
                  <span className="text-sm font-medium tabular-nums">
                    {row.score}/100
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <TruncatedText
                    className={cn('truncate text-sm', TWO_LINES_BELOW_DESKTOP)}
                    value={candidateLabel}
                  >
                    {candidateLabel}
                  </TruncatedText>
                  <p className="text-xs text-muted-foreground">
                    Còn lại:{' '}
                    {row.remainingAmount === null
                      ? 'Chưa có số dư'
                      : formatVND(row.remainingAmount)}{' '}
                    · Hạn thanh toán:{' '}
                    {row.dueDate
                      ? formatDate(row.dueDate)
                      : 'Chưa có hạn thanh toán'}
                  </p>
                </div>
                <div className="shrink-0 space-y-2">
                  <label
                    htmlFor={`allocation-${row.receivableId}`}
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    Số tiền phân bổ
                  </label>
                  <Input
                    name={`allocation-${row.receivableId}`}
                    autoComplete="off"
                    aria-label={`Số tiền phân bổ cho ${receivableLabel}`}
                    id={`allocation-${row.receivableId}`}
                    type="text"
                    inputMode="numeric"
                    className="h-10 w-full text-right tabular-nums sm:w-40"
                    value={amounts[row.receivableId] ?? ''}
                    onChange={(event) => {
                      setAmounts((current) => ({
                        ...current,
                        [row.receivableId]: event.target.value,
                      }));
                      setAllocationError(null);
                    }}
                  />
                </div>
              </div>
            );
          })}
          <p className="text-sm">
            Đã phân bổ:{' '}
            <span className="font-semibold tabular-nums">
              {formatVND(total)}
            </span>{' '}
            /{' '}
            <span className="tabular-nums text-muted-foreground">
              {formatVND(tx.amount)}
            </span>
          </p>
          {allocationError && (
            <p role="alert" className="text-sm text-destructive">
              {allocationError}
            </p>
          )}
          <label htmlFor="customer-search" className="grid gap-2 text-sm">
            <span>{customerPickerLabel}</span>
            <Input
              name="customerSearch"
              autoComplete="off"
              id="customer-search"
              value={customerSearch}
              onChange={(event) => {
                setCustomerSearch(event.target.value);
                setSelectedCustomerId('');
                if (selectedCombination) {
                  setSelectedCombination(null);
                  setAmounts({});
                }
              }}
              placeholder="Tên khách hàng, mã số thuế hoặc số điện thoại…"
            />
          </label>
          {customerPage && customerPage.items.length > 0 && (
            <Select
              value={selectedCustomerId}
              onValueChange={(customerId) => {
                setSelectedCustomerId(customerId);
                if (needsManualPick || selectedCombination) {
                  setAmounts({});
                }
                setSelectedCombination(null);
              }}
            >
              <SelectTrigger
                aria-label={customerPickerLabel}
                className="w-full"
              >
                <SelectValue placeholder="Chọn khách hàng" />
              </SelectTrigger>
              <SelectContent>
                {customerPage.items.map((customer) => (
                  <SelectItem key={customer.id} value={customer.id}>
                    {customer.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              disabled={!selectedCustomerId || prepaid.isPending}
              onClick={() =>
                prepaid.mutate(
                  { id: tx.id, customerId: selectedCustomerId },
                  {
                    onSuccess: () => onOpenChange(false),
                    onError: () =>
                      toast.error(
                        'Không thể ghi nhận công nợ. Vui lòng thử lại.',
                      ),
                  },
                )
              }
            >
              Ghi nhận công nợ
            </Button>
            <Button
              variant="outline"
              disabled={skip.isPending}
              onClick={() =>
                skip.mutate(tx.id, {
                  onSuccess: () => onOpenChange(false),
                  onError: () =>
                    toast.error(
                      'Không thể bỏ qua giao dịch. Vui lòng thử lại.',
                    ),
                })
              }
            >
              Bỏ qua
            </Button>
            <Button onClick={onMatch} disabled={!valid || splitMatch.isPending}>
              Khớp giao dịch
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
