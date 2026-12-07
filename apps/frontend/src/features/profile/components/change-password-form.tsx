import { useState } from 'react';
import { OtpInput } from '@/components/shared/otp-input';
import { PasswordInput } from '@/components/shared/password-input';
import { PasswordStrength } from '@/components/shared/password-strength';
import { ResendCodeButton } from '@/components/shared/resend-code-button';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  buildResendCooldownKey,
  useResendCooldown,
} from '@/lib/use-resend-cooldown';
import {
  useConfirmChangePassword,
  useRequestChangePasswordOtp,
  useResendChangePasswordOtp,
} from '../api/use-change-password';

interface ChangePasswordFormProps {
  onBack: () => void;
  onSuccess: () => void;
}

export function ChangePasswordForm({
  onBack,
  onSuccess,
}: ChangePasswordFormProps) {
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');

  const requestOtp = useRequestChangePasswordOtp();
  const confirmChange = useConfirmChangePassword();
  const resendOtp = useResendChangePasswordOtp();
  const { remainingSeconds, triggerResend, reset } = useResendCooldown(
    buildResendCooldownKey('change-password'),
  );

  function handleRequestOtp() {
    if (!currentPassword || requestOtp.isPending) return;
    requestOtp.mutate(currentPassword, {
      onSuccess: () => setStep('confirm'),
    });
  }

  function handleResendOtp() {
    triggerResend(() => resendOtp.mutateAsync()).catch(() => {});
  }

  function handleConfirm() {
    if (
      otp.length !== 6 ||
      !newPassword ||
      newPassword !== confirmPassword ||
      confirmChange.isPending
    )
      return;
    confirmChange.mutate(
      { otp, newPassword },
      {
        onSuccess: () => {
          reset();
          onSuccess();
        },
      },
    );
  }

  return (
    <form
      aria-label="Đổi mật khẩu"
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (step === 'request') handleRequestOtp();
        else handleConfirm();
      }}
    >
      <Button type="button" variant="ghost" size="sm" onClick={onBack}>
        ← Quay lại
      </Button>

      {step === 'request' ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="currentPassword">Mật khẩu hiện tại</Label>
            <PasswordInput
              className="h-11"
              id="currentPassword"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            disabled={!currentPassword || requestOtp.isPending}
          >
            {requestOtp.isPending ? 'Đang gửi…' : 'Gửi mã xác thực'}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Mã xác thực (6 chữ số)</Label>
            <OtpInput value={otp} onChange={setOtp} />
            <ResendCodeButton
              label="Gửi lại mã xác thực"
              pending={resendOtp.isPending}
              remainingSeconds={remainingSeconds}
              onClick={handleResendOtp}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="newPassword">Mật khẩu mới</Label>
            <PasswordInput
              className="h-11"
              id="newPassword"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <PasswordStrength password={newPassword} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Xác nhận mật khẩu mới</Label>
            <PasswordInput
              className="h-11"
              id="confirmPassword"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            disabled={
              otp.length !== 6 ||
              !newPassword ||
              newPassword !== confirmPassword ||
              confirmChange.isPending
            }
          >
            {confirmChange.isPending ? 'Đang xác nhận…' : 'Đổi mật khẩu'}
          </Button>
        </div>
      )}
    </form>
  );
}
