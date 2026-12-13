import { Permission } from '@casso-ar/shared-types';
import { Landmark } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/layout/empty-state';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import {
  useCustomerBankAccounts,
  useDeactivateCustomerBankAccount,
  useUpdateCustomerBankAccount,
} from '../api/use-customers';
import type { CustomerBankAccount } from '../types';
import { CustomerBankAccountDialog } from './customer-bank-account-dialog';

interface CreateDialogState {
  mode: 'create';
  account?: undefined;
}

interface EditDialogState {
  mode: 'edit';
  account: CustomerBankAccount;
}

type DialogState = CreateDialogState | EditDialogState;

interface ConfirmState {
  action: 'deactivate' | 'reactivate';
  account: CustomerBankAccount;
}

interface CustomerBankAccountsCardProps {
  customerId: string;
}

export function CustomerBankAccountsCard({
  customerId,
}: CustomerBankAccountsCardProps) {
  const { user } = useAuth();
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.CUSTOMER_BANK_ACCOUNT_MANAGE,
  );

  const query = useCustomerBankAccounts(customerId);
  const deactivateMutation = useDeactivateCustomerBankAccount(customerId);
  const updateMutation = useUpdateCustomerBankAccount(customerId);

  const [dialogState, setDialogState] = useState<DialogState | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const isConfirmPending =
    deactivateMutation.isPending || updateMutation.isPending;

  function handleConfirmError() {
    toast.error('Không thể cập nhật tài khoản ngân hàng.');
  }

  function handleConfirm() {
    if (!confirmState) return;

    if (confirmState.action === 'deactivate') {
      deactivateMutation.mutate(confirmState.account.id, {
        onSuccess: () => {
          setConfirmState(null);
          toast.success('Đã vô hiệu hóa tài khoản ngân hàng.');
        },
        onError: handleConfirmError,
      });
    } else {
      updateMutation.mutate(
        {
          id: confirmState.account.id,
          input: { isActive: true },
        },
        {
          onSuccess: () => {
            setConfirmState(null);
            toast.success('Đã khôi phục tài khoản ngân hàng.');
          },
          onError: handleConfirmError,
        },
      );
    }
  }

  const isEmpty = query.data?.items.length === 0;

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-1.5 pb-4">
          {/* In the customer-detail sidebar this card is ~358px wide, so a
              title+button row squeezed the title to 154px and wrapped it over
              four lines. Stack them once the row no longer fits. */}
          <div className="flex w-full flex-wrap items-start justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-[12rem] flex-1 items-start gap-2">
              <Landmark
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-info"
              />
              <CardTitle className="leading-snug">
                Tài khoản ngân hàng của khách
              </CardTitle>
            </div>
            {canManage && !isEmpty && (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => setDialogState({ mode: 'create' })}
              >
                Thêm tài khoản
              </Button>
            )}
          </div>
          {!isEmpty && (
            <CardDescription>
              Không bắt buộc — dùng để tự động khớp giao dịch chuyển khoản với
              khách hàng. Không có vẫn khớp thủ công được.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {query.isPending && (
            <p
              role="status"
              aria-live="polite"
              className="text-sm text-muted-foreground"
            >
              Đang tải tài khoản ngân hàng…
            </p>
          )}

          {query.isError && (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-destructive">
                Không thể tải tài khoản ngân hàng.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => query.refetch()}
              >
                Thử lại
              </Button>
            </div>
          )}

          {isEmpty && (
            <EmptyState
              density="compact"
              icon={Landmark}
              title="Chưa có tài khoản ngân hàng"
              description={`Không bắt buộc — việc khớp giao dịch vẫn hoạt động mà không cần thông tin này.${
                canManage
                  ? ' Thêm tài khoản nếu bạn đã biết số khách dùng để chuyển khoản.'
                  : ''
              }`}
              action={
                canManage ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDialogState({ mode: 'create' })}
                  >
                    Thêm tài khoản
                  </Button>
                ) : null
              }
            />
          )}

          {query.data && query.data.items.length > 0 && (
            <ul className="space-y-3">
              {query.data.items.map((account) => (
                <li
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span className="font-mono text-sm font-medium">
                      {account.accountNumberMasked}
                    </span>
                    <Badge variant={account.isActive ? 'secondary' : 'outline'}>
                      {account.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
                    </Badge>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Sửa ${account.accountNumberMasked}`}
                        onClick={() =>
                          setDialogState({ mode: 'edit', account })
                        }
                      >
                        Sửa
                      </Button>
                      {account.isActive ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive pointer-hover:hover:text-destructive"
                          aria-label={`Vô hiệu hóa ${account.accountNumberMasked}`}
                          onClick={() =>
                            setConfirmState({
                              action: 'deactivate',
                              account,
                            })
                          }
                        >
                          Vô hiệu hóa
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Khôi phục ${account.accountNumberMasked}`}
                          onClick={() =>
                            setConfirmState({
                              action: 'reactivate',
                              account,
                            })
                          }
                        >
                          Khôi phục
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <CustomerBankAccountDialog
        customerId={customerId}
        open={dialogState !== null}
        account={dialogState?.mode === 'edit' ? dialogState.account : undefined}
        onOpenChange={(open) => {
          if (!open) {
            setDialogState(null);
          }
        }}
      />

      {confirmState && (
        <AlertDialog
          open={confirmState !== null}
          onOpenChange={(open) => {
            if (!open && !isConfirmPending) {
              setConfirmState(null);
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {confirmState.action === 'deactivate'
                  ? 'Vô hiệu hóa tài khoản ngân hàng?'
                  : 'Khôi phục tài khoản ngân hàng?'}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {confirmState.action === 'deactivate'
                  ? 'Tài khoản này sẽ không còn được dùng để tự động đối soát, nhưng vẫn được giữ trong lịch sử khách hàng.'
                  : 'Tài khoản này sẽ được dùng lại để tự động đối soát sau khi khôi phục.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                disabled={isConfirmPending}
                onClick={() => setConfirmState(null)}
              >
                Hủy
              </AlertDialogCancel>
              <AlertDialogAction
                variant={
                  confirmState.action === 'deactivate'
                    ? 'destructive'
                    : 'default'
                }
                disabled={isConfirmPending}
                onClick={(e) => {
                  e.preventDefault();
                  handleConfirm();
                }}
              >
                {isConfirmPending
                  ? 'Đang xử lý…'
                  : confirmState.action === 'deactivate'
                    ? 'Vô hiệu hóa'
                    : 'Khôi phục'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
