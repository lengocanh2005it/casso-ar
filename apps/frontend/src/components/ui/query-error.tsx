import { Button } from './button';

export function QueryError({
  message,
  onRetry,
  isRetrying = false,
}: {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
}) {
  return (
    <div
      role="alert"
      aria-live="polite"
      className="flex flex-wrap items-center gap-3"
    >
      <p className="text-destructive">{message}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={isRetrying}
        onClick={onRetry}
      >
        {isRetrying ? 'Đang thử lại…' : 'Thử lại'}
      </Button>
    </div>
  );
}
