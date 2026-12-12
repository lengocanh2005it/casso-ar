import { Button, type ButtonProps } from '@/components/ui/button';

interface ResendCodeButtonProps {
  label: string;
  pending: boolean;
  remainingSeconds: number;
  onClick: () => void;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
}

export function ResendCodeButton({
  label,
  pending,
  remainingSeconds,
  onClick,
  variant = 'link',
  size,
  className = 'min-h-11 h-auto px-0 py-1 text-sm',
}: ResendCodeButtonProps) {
  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={onClick}
        disabled={pending || remainingSeconds > 0}
      >
        {pending
          ? 'Đang gửi…'
          : remainingSeconds > 0
            ? `${label} (${remainingSeconds}s)`
            : label}
      </Button>
      {remainingSeconds > 0 && (
        // Visual countdown only: a live region here would announce every
        // second tick to screen-reader users. The button text carries the
        // same information for anyone who navigates to it.
        <p aria-hidden="true" className="text-xs text-muted-foreground">
          Bạn có thể gửi lại sau {remainingSeconds} giây.
        </p>
      )}
    </div>
  );
}
