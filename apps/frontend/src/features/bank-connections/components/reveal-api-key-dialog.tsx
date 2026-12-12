import { useState } from 'react';
import { toast } from 'sonner';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorCode } from '@/lib/api-client';
import { useRevealCassoFlowApiKey } from '../api/use-bank-connections';

export function RevealApiKeyDialog({
  authorizationId,
}: {
  authorizationId: string;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const revealMutation = useRevealCassoFlowApiKey();

  const handleSubmit = () => {
    if (!password) return;
    revealMutation.mutate(
      { authorizationId, password },
      {
        onSuccess: (result) => {
          setError(null);
          setRevealedKey(result.apiKey);
        },
        onError: (mutationError) =>
          setError(
            getApiErrorCode(mutationError) === 'UNAUTHORIZED'
              ? 'Mật khẩu không đúng.'
              : 'Không thể hiện mã kết nối. Vui lòng thử lại.',
          ),
      },
    );
  };

  async function copyKey() {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey);
      toast.success('Đã sao chép mã kết nối.');
    } catch {
      toast.error('Không thể sao chép mã kết nối.');
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          revealMutation.reset();
          setPassword('');
          setError(null);
          setRevealedKey(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Hiện mã kết nối
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hiện mã kết nối Casso Flow</DialogTitle>
          <DialogDescription>
            Nhập lại mật khẩu tài khoản của bạn để xem mã kết nối (API Key) đã
            nhập.
          </DialogDescription>
        </DialogHeader>
        {revealedKey ? (
          <div className="space-y-2">
            <Label htmlFor="revealed-api-key">Mã kết nối</Label>
            <Input
              id="revealed-api-key"
              name="revealedApiKey"
              autoComplete="off"
              spellCheck={false}
              readOnly
              value={revealedKey}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copyKey()}
            >
              Sao chép
            </Button>
          </div>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              handleSubmit();
            }}
          >
            <Label htmlFor="reveal-password">Mật khẩu</Label>
            <Input
              id="reveal-password"
              name="password"
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                setError(null);
              }}
              autoComplete="current-password"
              spellCheck={false}
              aria-invalid={error !== null}
              aria-describedby={error ? 'reveal-password-error' : undefined}
            />
            {error && (
              <p
                id="reveal-password-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {error}
              </p>
            )}
          </form>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Đóng</Button>
          </DialogClose>
          {!revealedKey && (
            <Button
              type="button"
              disabled={revealMutation.isPending || password.length === 0}
              onClick={handleSubmit}
            >
              Xác nhận
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
