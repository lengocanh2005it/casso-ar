import { Gauge } from 'lucide-react';
import { useCopilotUsage } from '../api/copilot-api';

const numberFormatter = new Intl.NumberFormat('vi-VN');

export function UsageIndicator() {
  const { data, isPending, isError } = useCopilotUsage();

  if (isPending || isError || !data) return null;

  const percentUsed =
    data.turnsLimit > 0
      ? Math.min(100, Math.max(0, (data.turnsUsed / data.turnsLimit) * 100))
      : 0;
  const isNearLimit = percentUsed >= 80;

  return (
    <div className="w-full max-w-xs space-y-1.5 sm:w-fit sm:max-w-none">
      <p
        className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs text-primary dark:border-primary/30 dark:bg-primary/10"
        aria-live="polite"
      >
        <Gauge aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="sm:whitespace-nowrap">
          Đã dùng {numberFormatter.format(data.turnsUsed)}/
          {numberFormatter.format(data.turnsLimit)} lượt Copilot trong tháng này
        </span>
      </p>
      <div
        role="progressbar"
        aria-label="Mức sử dụng Copilot trong tháng"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percentUsed)}
        aria-valuetext={`${Math.round(percentUsed)}%`}
        className="h-1 overflow-hidden rounded-full bg-primary/15"
      >
        <div
          className={`h-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${
            isNearLimit ? 'bg-destructive' : 'bg-primary'
          }`}
          style={{ width: `${percentUsed}%` }}
        />
      </div>
    </div>
  );
}
