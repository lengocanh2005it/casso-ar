import { INVITABLE_ROLES, Permission, Role } from '@casso-ar/shared-types';
import { Users } from 'lucide-react';
import { memo, useCallback, useEffect, useState } from 'react';
import { SectionCard } from '@/components/layout/section-card';
import { SectionHeading } from '@/components/layout/section-heading';
import { InitialsAvatar } from '@/components/shared/initials-avatar';
import {
  TruncatedName,
  TruncatedText,
  TWO_LINES_BELOW_DESKTOP,
} from '@/components/shared/truncated-text';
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
import { Input } from '@/components/ui/input';
import { QueryError } from '@/components/ui/query-error';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { StatusBadge } from '@/components/ui/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import { ROLE_LABELS } from '@/lib/role-labels';
import { cn } from '@/lib/utils';
import {
  useBlockMember,
  useChangeMemberRole,
  useInviteMember,
  useOrganizationMembers,
  useRemoveMember,
  useUnblockMember,
} from '../api/use-settings';
import type { MembershipStatus, OrganizationMember } from '../types';
import { OwnershipTransferDialog } from './ownership-transfer-dialog';
import { PendingInvitesTable } from './pending-invites-table';
import { SettingsListPagination } from './settings-list-pagination';

const roles = Object.values(Role);

type StatusFilter = 'ALL' | MembershipStatus;

const roleSelectItems = INVITABLE_ROLES.map((item) => (
  <SelectItem key={item} value={item}>
    {ROLE_LABELS[item]}
  </SelectItem>
));

const statusFilterItems = (
  <>
    <SelectItem value="ALL">Tất cả</SelectItem>
    <SelectItem value="ACTIVE">Đang hoạt động</SelectItem>
    <SelectItem value="BLOCKED">Đã chặn</SelectItem>
  </>
);

interface MembersTableProps {
  members: OrganizationMember[];
  emptyMessage: string;
  canManage: boolean;
  canBlock: boolean;
  currentUserId: string | null | undefined;
  onRoleChange: (userId: string, role: Role) => void;
  onRemove: (userId: string) => void;
  onBlock: (userId: string) => void;
  onUnblock: (userId: string) => void;
}

const MembersTable = memo(function MembersTable({
  members,
  emptyMessage,
  canManage,
  canBlock,
  currentUserId,
  onRoleChange,
  onRemove,
  onBlock,
  onUnblock,
}: MembersTableProps) {
  const showActions = canManage || canBlock;
  const colSpan = showActions ? 4 : 3;

  return (
    <Table>
      <TableHeader className="max-lg:hidden">
        <TableRow>
          <TableHead>Tên</TableHead>
          <TableHead>Vai trò</TableHead>
          <TableHead>Trạng thái</TableHead>
          {showActions && <TableHead>Thao tác</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody className="max-lg:flex max-lg:flex-col max-lg:gap-3">
        {members.length === 0 && (
          <TableRow className="max-lg:grid max-lg:grid-cols-1 max-lg:rounded-lg max-lg:border-0 max-lg:ring-1 max-lg:ring-inset max-lg:ring-border">
            <TableCell
              colSpan={colSpan}
              className="text-center text-muted-foreground max-lg:p-3"
            >
              {emptyMessage}
            </TableCell>
          </TableRow>
        )}
        {members.map((member) => {
          const isSelf = member.userId === currentUserId;
          const isBlocked = member.status === 'BLOCKED';
          return (
            <TableRow
              key={member.id}
              className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:items-start max-lg:gap-x-3 max-lg:gap-y-3 max-lg:rounded-lg max-lg:border-0 max-lg:ring-1 max-lg:ring-inset max-lg:ring-border max-lg:bg-background max-lg:p-3"
            >
              {/* Name over address: a column each pushed role, status and
                  actions off screen as soon as either value was long. */}
              <TableCell className="max-lg:col-span-2 max-lg:min-w-0 max-lg:p-0 lg:w-full lg:max-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <InitialsAvatar name={member.name} size="sm" />
                  <div className="min-w-0">
                    <TruncatedName name={member.name} className="font-medium" />
                    <TruncatedText
                      className={cn(
                        'block truncate text-xs text-muted-foreground',
                        TWO_LINES_BELOW_DESKTOP,
                      )}
                      value={member.email}
                    >
                      {member.email}
                    </TruncatedText>
                  </div>
                </div>
              </TableCell>
              <TableCell className="min-w-0 max-lg:col-start-1 max-lg:row-start-2 max-lg:p-0 max-sm:col-span-2 lg:whitespace-nowrap">
                <span className="mb-1 block text-xs text-muted-foreground lg:hidden">
                  Vai trò
                </span>
                {canManage && !isSelf ? (
                  <Select
                    value={member.role}
                    onValueChange={(value) => {
                      const nextRole = roles.find((item) => item === value);
                      if (nextRole) onRoleChange(member.userId, nextRole);
                    }}
                  >
                    <SelectTrigger
                      aria-label={`Vai trò của ${member.name}`}
                      className="max-lg:w-full max-sm:whitespace-normal max-sm:text-left max-sm:data-[size=default]:h-auto max-sm:*:data-[slot=select-value]:line-clamp-2"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>{roleSelectItems}</SelectContent>
                  </Select>
                ) : (
                  ROLE_LABELS[member.role]
                )}
              </TableCell>
              <TableCell className="max-lg:col-start-2 max-lg:row-start-2 max-lg:p-0 max-lg:text-right max-sm:col-span-2 max-sm:col-start-1 max-sm:row-start-3 max-sm:flex max-sm:items-center max-sm:justify-between">
                <span className="mb-1 block text-xs text-muted-foreground max-sm:mb-0 lg:hidden">
                  Trạng thái
                </span>
                <StatusBadge
                  tone={isBlocked ? 'danger' : 'success'}
                  label={isBlocked ? 'Đã chặn' : 'Đang hoạt động'}
                  className={
                    isBlocked
                      ? 'animate-in fade-in zoom-in duration-150 ease-out motion-reduce:animate-none'
                      : undefined
                  }
                />
              </TableCell>
              {showActions && (
                <TableCell className="min-w-0 max-lg:col-span-2 max-lg:col-start-1 max-lg:row-start-3 max-lg:p-0 max-sm:row-start-4">
                  {!isSelf && (
                    <span className="mb-2 block text-xs text-muted-foreground lg:hidden">
                      Thao tác
                    </span>
                  )}
                  <div className="flex flex-wrap gap-2 lg:flex-nowrap">
                    {canManage && !isSelf && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="destructive"
                            size="sm"
                            aria-label={`Xoá ${member.name}`}
                            className="max-lg:flex-1"
                          >
                            Xoá
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              Xoá {member.name} khỏi tổ chức?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              Người này sẽ mất quyền truy cập ngay lập tức. Thao
                              tác này không thể hoàn tác.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Hủy</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => onRemove(member.userId)}
                            >
                              Xác nhận
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                    {canBlock && !isSelf && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`${isBlocked ? 'Bỏ chặn' : 'Chặn'} ${member.name}`}
                            className="max-lg:flex-1"
                          >
                            {isBlocked ? 'Bỏ chặn' : 'Chặn'}
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>
                              {isBlocked
                                ? `Bỏ chặn ${member.name}?`
                                : `Chặn quyền truy cập của ${member.name}?`}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              {isBlocked
                                ? 'Người này sẽ được khôi phục quyền truy cập vào tổ chức.'
                                : 'Người này sẽ mất quyền truy cập ngay lập tức. Bạn có thể bỏ chặn lại bất cứ lúc nào.'}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Hủy</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() =>
                                isBlocked
                                  ? onUnblock(member.userId)
                                  : onBlock(member.userId)
                              }
                            >
                              Xác nhận
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
});

export function UsersTab() {
  const { user } = useAuth();
  const canView =
    user?.role === Role.OWNER || user?.role === Role.FINANCE_MANAGER;
  const canInvite = hasPermission(user?.role ?? null, Permission.USER_MANAGE);
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.ORGANIZATION_MANAGE,
  );
  const canBlock = hasPermission(user?.role ?? null, Permission.MEMBER_BLOCK);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>(Role.ACCOUNTANT);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [memberPage, setMemberPage] = useState(1);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);
  const isOwner = user?.role === Role.OWNER;
  const status = statusFilter === 'ALL' ? undefined : statusFilter;
  const membersQuery = useOrganizationMembers(
    canView ? user?.organizationId : undefined,
    memberPage,
    status,
    20,
  );
  const transferMembersQuery = useOrganizationMembers(
    isOwner && transferDialogOpen ? user?.organizationId : undefined,
    1,
    'ACTIVE',
    100,
  );
  const invite = useInviteMember();
  const changeRole = useChangeMemberRole(user?.organizationId);
  const removeMember = useRemoveMember(user?.organizationId);
  const blockMember = useBlockMember(user?.organizationId, memberPage, status);
  const unblockMember = useUnblockMember(
    user?.organizationId,
    memberPage,
    status,
  );

  useEffect(() => {
    const data = membersQuery.data;
    if (!data) return;
    const totalPages = Math.max(1, Math.ceil(data.total / data.limit));
    if (memberPage > totalPages) setMemberPage(totalPages);
  }, [memberPage, membersQuery.data]);
  const membersPageOutOfRange =
    membersQuery.data !== undefined &&
    memberPage >
      Math.max(1, Math.ceil(membersQuery.data.total / membersQuery.data.limit));

  const handleRoleChange = useCallback(
    (userId: string, nextRole: Role) => {
      changeRole.mutate({ userId, role: nextRole });
    },
    [changeRole],
  );

  const handleRemove = useCallback(
    (userId: string) => {
      removeMember.mutate(userId);
    },
    [removeMember],
  );

  const handleBlock = useCallback(
    (userId: string) => {
      blockMember.mutate(userId);
    },
    [blockMember],
  );

  const handleUnblock = useCallback(
    (userId: string) => {
      unblockMember.mutate(userId);
    },
    [unblockMember],
  );

  if (!canView) return null;

  function submit() {
    if (!user?.organizationId || !email.trim()) return;
    invite.mutate(
      { organizationId: user.organizationId, email: email.trim(), role },
      { onSuccess: () => setEmail('') },
    );
  }

  const members = membersQuery.data?.items ?? [];
  const transferCandidates = (transferMembersQuery.data?.items ?? [])
    .filter(
      (member) =>
        member.role !== Role.OWNER &&
        member.status === 'ACTIVE' &&
        member.joinedAt !== null,
    )
    .map((member) => ({
      userId: member.userId,
      name: member.name,
      email: member.email,
    }));

  const emptyMessage =
    statusFilter === 'ALL'
      ? 'Chưa có thành viên nào.'
      : 'Không có thành viên nào phù hợp với bộ lọc.';

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={Users}
        title="Người dùng"
        description="Quản lý thành viên, vai trò và lời mời trong tổ chức."
      />
      <div className="space-y-6">
        {canInvite && (
          <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
            <label
              className="w-full max-w-sm space-y-2 text-sm"
              htmlFor="invite-email"
            >
              <span className="block">Email</span>
              <Input
                id="invite-email"
                name="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    submit();
                  }
                }}
                placeholder="email@example.com"
              />
            </label>
            <div className="space-y-2 text-sm">
              <span className="block">Vai trò</span>
              <Select
                value={role}
                onValueChange={(value) => {
                  const nextRole = roles.find((item) => item === value);
                  if (nextRole) setRole(nextRole);
                }}
              >
                <SelectTrigger aria-label="Vai trò">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>{roleSelectItems}</SelectContent>
              </Select>
            </div>
            <Button
              disabled={!email.trim() || invite.isPending}
              onClick={submit}
            >
              {invite.isPending && <Spinner className="size-4" />}
              {invite.isPending ? 'Đang mời…' : 'Mời thành viên'}
            </Button>
          </div>
        )}
        {isOwner && (
          <OwnershipTransferDialog
            open={transferDialogOpen}
            onOpenChange={setTransferDialogOpen}
            organizationId={user.organizationId}
            candidates={transferCandidates}
          />
        )}
        <SectionCard
          icon={Users}
          title="Thành viên"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {isOwner && (
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={() => setTransferDialogOpen(true)}
                >
                  Chuyển quyền sở hữu
                </Button>
              )}
              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value as StatusFilter);
                  setMemberPage(1);
                }}
              >
                <SelectTrigger aria-label="Lọc theo trạng thái">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>{statusFilterItems}</SelectContent>
              </Select>
            </div>
          }
        >
          {membersQuery.isPending && <TableSkeleton rows={5} />}
          {membersQuery.isError && (
            <QueryError
              message="Không thể tải thành viên."
              onRetry={() => void membersQuery.refetch()}
              isRetrying={membersQuery.isFetching}
            />
          )}
          {membersPageOutOfRange && (
            <p role="status" aria-live="polite">
              Đang cập nhật danh sách thành viên…
            </p>
          )}
          {membersQuery.data && !membersPageOutOfRange && (
            <>
              <MembersTable
                members={members}
                emptyMessage={emptyMessage}
                canManage={canManage}
                canBlock={canBlock}
                currentUserId={user?.id}
                onRoleChange={handleRoleChange}
                onRemove={handleRemove}
                onBlock={handleBlock}
                onUnblock={handleUnblock}
              />
              <SettingsListPagination
                page={memberPage}
                total={membersQuery.data.total}
                limit={membersQuery.data.limit}
                label="thành viên"
                onPageChange={setMemberPage}
              />
            </>
          )}
        </SectionCard>
        {canManage && (
          <PendingInvitesTable organizationId={user?.organizationId} />
        )}
      </div>
    </div>
  );
}
