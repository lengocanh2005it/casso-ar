import { Permission } from '@casso-ar/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import { openDispute, resolveDispute } from '../api/receivables-api';

export function DisputeDialog({
  receivableId,
  isDisputed,
  disputeId,
}: {
  receivableId: string;
  isDisputed: boolean;
  disputeId: string | null;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const openMutation = useMutation({
    mutationFn: () => openDispute(receivableId, { reason }),
    onSuccess: () => {
      setReason('');
      setOpen(false);
      void queryClient.invalidateQueries({
        queryKey: ['receivable', receivableId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['receivable-timeline', receivableId],
      });
    },
  });
  const resolveMutation = useMutation({
    mutationFn: () => resolveDispute(disputeId ?? ''),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({
        queryKey: ['receivable', receivableId],
      });
      void queryClient.invalidateQueries({
        queryKey: ['receivable-timeline', receivableId],
      });
    },
  });

  if (!hasPermission(user?.role ?? null, Permission.RECEIVABLE_DISPUTE)) {
    return null;
  }

  const activeMutation = isDisputed ? resolveMutation : openMutation;
  const mutationError = activeMutation.isError
    ? isDisputed
      ? 'Không thể đóng tranh chấp. Vui lòng thử lại.'
      : 'Không thể mở tranh chấp. Vui lòng thử lại.'
    : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          {isDisputed ? 'Đóng tranh chấp' : 'Mở tranh chấp'}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isDisputed ? 'Đóng tranh chấp' : 'Mở tranh chấp'}
          </DialogTitle>
          <DialogDescription>
            {isDisputed
              ? 'Xác nhận khi vấn đề của khoản phải thu đã được giải quyết.'
              : 'Ghi lại lý do để mọi người cùng theo dõi khoản phải thu này.'}
          </DialogDescription>
        </DialogHeader>
        {mutationError && (
          <p role="alert" className="text-sm text-destructive">
            {mutationError}
          </p>
        )}
        {isDisputed ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button
              variant="destructive"
              disabled={resolveMutation.isPending || disputeId === null}
              onClick={() => resolveMutation.mutate()}
            >
              Xác nhận đóng tranh chấp
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Label className="block space-y-2">
              <span className="block text-sm">Lý do tranh chấp</span>
              <Textarea
                name="reason"
                required
                placeholder="Nhập lý do tranh chấp…"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Label>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Hủy
              </Button>
              <Button
                disabled={!reason.trim() || openMutation.isPending}
                onClick={() => openMutation.mutate()}
              >
                Xác nhận mở tranh chấp
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
