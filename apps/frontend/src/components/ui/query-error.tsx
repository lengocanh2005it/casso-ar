import { cn } from '@/lib/utils';
import { Button } from './button';

export function QueryError({
  message,
  onRetry,
  isRetrying = false,
  framed = false,
}: {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
  /** A failure that takes a whole page section: give it a card to sit in. */
  framed?: boolean;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-3',
        framed &&
          'justify-center rounded-xl border bg-card px-4 py-8 text-center',
      )}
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
