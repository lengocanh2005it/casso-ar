import { Permission } from '@casso-ar/shared-types';
import { Landmark } from 'lucide-react';
import { Fragment, useState } from 'react';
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  StatusBadge,
  type StatusBadgeTone,
} from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { LANDING_STEPS } from '@/features/landing/landing-data';
import { formatDateTime } from '@/lib/format';
import { hasPermission } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import {
  useDisconnectConnection,
  usePreviewCassoFlowAuthorizationRotation,
  useRotateCassoFlowAuthorization,
} from '../api/use-bank-connections';
import type { BankConnection, BankConnectionStatus } from '../types';
import { AuthorizationHistoryDialog } from './authorization-history-dialog';
import { CassoFlowAccountPicker } from './casso-flow-account-picker';
import { ConnectDialog } from './connect-dialog';
import { RevealApiKeyDialog } from './reveal-api-key-dialog';

const statusLabels: Record<BankConnectionStatus, string> = {
  PENDING_AUTHORIZATION: 'Chờ cấp quyền',
  ACTIVE: 'Đang hoạt động',
  REQUIRES_REAUTHORIZATION: 'Cần cấp quyền lại',
  REVOKED: 'Đã thu hồi',
  DISCONNECTED: 'Đã ngắt kết nối',
  ERROR: 'Lỗi',
};

const statusTones: Record<BankConnectionStatus, StatusBadgeTone> = {
  PENDING_AUTHORIZATION: 'warning',
  ACTIVE: 'success',
  REQUIRES_REAUTHORIZATION: 'warning',
  REVOKED: 'danger',
  DISCONNECTED: 'neutral',
  ERROR: 'danger',
};

function groupConnections(
  connections: BankConnection[],
): Array<[string, BankConnection[]]> {
  const groups = new Map<string, BankConnection[]>();
  for (const connection of connections) {
    const group = groups.get(connection.cassoFlowAuthorizationId) ?? [];
    group.push(connection);
    groups.set(connection.cassoFlowAuthorizationId, group);
  }
  return Array.from(groups.entries());
}

/** Several button sets need labels, and more room than a card header has. */
export function hasSeveralAuthorizations(connections: BankConnection[]) {
  return groupConnections(connections).length > 1;
}

function AuthorizationActions({
  authorizationId,
  canManage,
  canRevealKey,
}: {
  authorizationId: string;
  canManage: boolean;
  canRevealKey: boolean;
}) {
  const [rotationOpen, setRotationOpen] = useState(false);
  const previewRotationMutation = usePreviewCassoFlowAuthorizationRotation();
  const rotateMutation = useRotateCassoFlowAuthorization();

  return (
    <>
      {canRevealKey && (
        <>
          <AuthorizationHistoryDialog authorizationId={authorizationId} />
          <RevealApiKeyDialog authorizationId={authorizationId} />
        </>
      )}
      {canManage && (
        <Dialog open={rotationOpen} onOpenChange={setRotationOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              Đổi mã kết nối
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                Đổi mã kết nối <span className="text-primary">Casso Flow</span>
              </DialogTitle>
              <DialogDescription>
                Nhập mã kết nối mới để cập nhật quyền truy cập cho các tài khoản
                trong nhóm này.
              </DialogDescription>
            </DialogHeader>
            <CassoFlowAccountPicker
              onPreview={(apiKey) =>
                previewRotationMutation.mutateAsync({
                  authorizationId,
                  apiKey,
                })
              }
              onConfirm={(apiKey) =>
                rotateMutation.mutateAsync({
                  authorizationId,
                  apiKey,
                })
              }
              onCompleted={() => setRotationOpen(false)}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function ConnectionActions({
  connections,
}: {
  connections: BankConnection[];
}) {
  const { user } = useAuth();
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.BANK_CONNECTION_MANAGE,
  );
  const canRevealKey = hasPermission(
    user?.role ?? null,
    Permission.BANK_CONNECTION_REVEAL_KEY,
  );

  if (!connections.length || (!canManage && !canRevealKey)) return null;

  const groups = groupConnections(connections);

  return (
    <div
      className={
        groups.length === 1
          ? 'flex flex-wrap justify-end gap-2'
          : 'flex flex-wrap gap-x-8 gap-y-3'
      }
    >
      {groups.map(([authorizationId, [first, ...others]]) => {
        const actions = (
          <AuthorizationActions
            key={authorizationId}
            authorizationId={authorizationId}
            canManage={canManage}
            canRevealKey={canRevealKey}
          />
        );
        // Two authorizations give two identical button sets; say whose each is.
        return groups.length === 1 ? (
          actions
        ) : (
          <fieldset key={authorizationId} className="min-w-0">
            <legend className="mb-1 text-xs text-muted-foreground">
              {first.bankName} · {first.accountNumber}
              {others.length > 0 && ` và ${others.length} tài khoản khác`}
            </legend>
            <div className="flex flex-wrap gap-2">{actions}</div>
          </fieldset>
        );
      })}
    </div>
  );
}

export function ConnectionTable({
  connections,
}: {
  connections: BankConnection[];
}) {
  const { user } = useAuth();
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.BANK_CONNECTION_MANAGE,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const disconnectMutation = useDisconnectConnection();
  const groups = groupConnections(connections);

  if (connections.length === 0) {
    return (
      <div className="space-y-4">
        <EmptyState
          density="compact"
          icon={Landmark}
          title="Chưa có kết nối ngân hàng"
          description="Kết nối Casso Flow để tự động đồng bộ giao dịch ngân hàng."
          action={<ConnectDialog />}
        />
        <ol className="grid gap-3 md:grid-cols-3">
          {LANDING_STEPS.map((step) => (
            <li key={step.step} className="flex gap-3 rounded-lg border p-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-sm font-semibold text-primary">
                {step.step}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium">{step.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader className="max-lg:hidden">
        <TableRow>
          <TableHead className="min-w-40">Ngân hàng</TableHead>
          <TableHead className="min-w-44 text-right">Số tài khoản</TableHead>
          <TableHead className="min-w-36">Trạng thái</TableHead>
          <TableHead className="min-w-36 text-right lg:max-xl:hidden">
            Đồng bộ gần nhất
          </TableHead>
          {canManage && <TableHead className="min-w-32">Thao tác</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map(([authorizationId, group]) => (
          <Fragment key={authorizationId}>
            {group.map((connection) => (
              // Below lg: bank name as an unlabelled title, then the three
              // secondary fields with real spacing between them. Labeling
              // every row left each label 2px above the value it described,
              // which read as one dense block.
              <TableRow
                key={connection.id}
                className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:items-center max-lg:gap-x-3 max-lg:gap-y-3 max-lg:border-b-0 max-lg:border-t max-lg:px-1 max-lg:py-4"
              >
                <TableCell className="min-w-40 max-w-56 break-words font-medium max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-1 max-lg:max-w-none max-lg:p-0 max-lg:text-base">
                  {connection.bankName}
                </TableCell>
                <TableCell className="min-w-44 max-w-56 break-all text-right tabular-nums max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-2 max-lg:max-w-none max-lg:p-0 max-lg:text-sm max-lg:text-left">
                  <span className="mb-1 block text-xs text-muted-foreground lg:hidden">
                    Số tài khoản
                  </span>
                  {connection.accountNumber}
                </TableCell>
                <TableCell className="max-lg:col-start-1 max-lg:row-start-3 max-lg:p-0 max-lg:text-sm">
                  <span className="mb-1 block text-xs text-muted-foreground lg:hidden">
                    Trạng thái
                  </span>
                  <StatusBadge
                    tone={statusTones[connection.status]}
                    label={statusLabels[connection.status]}
                  />
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums lg:max-xl:hidden max-lg:col-start-2 max-lg:row-start-3 max-lg:p-0 max-lg:text-sm">
                  <span className="mb-1 block text-xs text-muted-foreground lg:hidden">
                    Đồng bộ gần nhất
                  </span>
                  {connection.lastSyncAt
                    ? formatDateTime(connection.lastSyncAt)
                    : '—'}
                </TableCell>
                {canManage && (
                  <TableCell
                    className={cn(
                      'min-w-32 max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-4 max-lg:p-0 max-lg:text-sm',
                      connection.status !== 'ACTIVE' && 'max-lg:hidden',
                    )}
                  >
                    <span className="mb-1 block text-xs text-muted-foreground lg:hidden">
                      Thao tác
                    </span>
                    {connection.status === 'ACTIVE' && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Ngắt kết nối ${connection.bankName} — ${connection.accountNumber}`}
                            onClick={() => setPendingId(connection.id)}
                          >
                            Ngắt kết nối
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              Ngắt kết nối ngân hàng?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              Dữ liệu đã đồng bộ vẫn được giữ lại.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Hủy</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => {
                                if (pendingId) {
                                  disconnectMutation.mutate(pendingId);
                                }
                              }}
                            >
                              Xác nhận
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </Fragment>
        ))}
      </TableBody>
    </Table>
  );
}
