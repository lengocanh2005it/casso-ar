import { Permission } from '@casso-ar/shared-types';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import { useWriteOffReceivable } from '../api/use-receivables';

export function WriteOffDialog({ receivableId }: { receivableId: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const mutation = useWriteOffReceivable();

  if (!hasPermission(user?.role ?? null, Permission.RECEIVABLE_WRITE_OFF)) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive">Xóa nợ</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Xóa nợ khoản phải thu này</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          Chấp nhận mất phần còn lại của khoản phải thu này. Không thể hoàn tác
          thao tác này.
        </DialogDescription>
        {mutation.isError && (
          <p role="alert" className="text-sm text-destructive">
            Không thể xóa nợ khoản phải thu.
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Đóng</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() =>
              mutation.mutate(receivableId, { onSuccess: () => setOpen(false) })
            }
          >
            {mutation.isPending ? 'Đang xử lý…' : 'Xác nhận xóa nợ'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
