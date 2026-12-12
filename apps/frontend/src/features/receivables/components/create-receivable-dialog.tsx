import { Permission } from '@casso-ar/shared-types';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { useCustomers } from '@/features/customers/api/use-customers';
import { parseVndInput } from '@/lib/format';
import { hasPermission } from '@/lib/rbac';
import { useCreateReceivable } from '../api/use-receivables';

export function CreateReceivableDialog() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [originalAmount, setOriginalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const mutation = useCreateReceivable();
  const { data: customerPage } = useCustomers(
    customerSearch,
    1,
    open && customerSearch.trim().length > 0,
  );

  if (!hasPermission(user?.role ?? null, Permission.RECEIVABLE_WRITE)) {
    return null;
  }

  function reset() {
    setCustomerId('');
    setCustomerSearch('');
    setOriginalAmount('');
    setDueDate('');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>Tạo khoản phải thu</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tạo khoản phải thu</DialogTitle>
          <DialogDescription>
            Nhập thông tin khoản tiền khách hàng cần thanh toán.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(
              {
                customerId,
                originalAmount: parseVndInput(originalAmount),
                dueDate,
              },
              {
                onSuccess: () => {
                  reset();
                  setOpen(false);
                },
              },
            );
          }}
        >
          <Label className="block space-y-2" htmlFor="customer-search">
            <span className="block text-sm">Tìm khách hàng</span>
            <Input
              id="customer-search"
              name="customerSearch"
              autoComplete="off"
              required
              value={customerSearch}
              onChange={(event) => {
                setCustomerSearch(event.target.value);
                setCustomerId('');
              }}
              placeholder="Tên khách hàng, mã số thuế hoặc số điện thoại…"
            />
          </Label>
          {customerPage?.items.length ? (
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger aria-label="Khách hàng" className="w-full">
                <SelectValue placeholder="Chọn khách hàng" />
              </SelectTrigger>
              <SelectContent>
                {customerPage.items.map((customer) => (
                  <SelectItem key={customer.id} value={customer.id}>
                    <span className="block min-w-0 flex-1 truncate">
                      {customer.name || 'Chưa có tên khách hàng'}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Label className="block space-y-2">
            <span className="block text-sm">Số tiền (đồng)</span>
            <Input
              name="originalAmount"
              autoComplete="off"
              required
              type="text"
              inputMode="numeric"
              value={originalAmount}
              onChange={(event) => setOriginalAmount(event.target.value)}
            />
            <span className="block text-xs font-normal text-muted-foreground">
              Nguyên đồng, ví dụ: 12.500.000 (chấp nhận dấu chấm phân cách)
            </span>
          </Label>
          <Label className="block space-y-2">
            <span className="block text-sm">Hạn thanh toán</span>
            <Input
              name="dueDate"
              autoComplete="off"
              required
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </Label>
          {mutation.isError && (
            <p
              role="alert"
              aria-live="polite"
              className="text-sm text-destructive"
            >
              Không thể tạo khoản phải thu.
            </p>
          )}
          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={mutation.isPending || !customerId}>
              {mutation.isPending ? 'Đang lưu…' : 'Tạo khoản phải thu'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
