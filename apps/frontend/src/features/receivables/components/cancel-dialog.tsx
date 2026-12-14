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
import { useCancelReceivable } from '../api/use-receivables';

export function CancelDialog({ receivableId }: { receivableId: string }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const mutation = useCancelReceivable();

  if (!hasPermission(user?.role ?? null, Permission.RECEIVABLE_WRITE_OFF)) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Hủy khoản phải thu</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hủy khoản phải thu này</DialogTitle>
        </DialogHeader>
        <DialogDescription>
          Chỉ áp dụng khi chưa có khoản thanh toán nào. Nếu đã có tiền, hãy dùng
          chức năng Xóa nợ thay thế.
        </DialogDescription>
        {mutation.isError && (
          <p role="alert" className="text-sm text-destructive">
            Không thể hủy khoản phải thu.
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
            {mutation.isPending ? 'Đang xử lý…' : 'Xác nhận hủy'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
