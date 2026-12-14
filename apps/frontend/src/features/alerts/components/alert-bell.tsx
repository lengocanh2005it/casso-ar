import { Permission } from '@casso-ar/shared-types';
import { Bell } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import { useAlerts } from '../api/use-alerts';
import { AlertPanel } from './alert-panel';

export function AlertBell() {
  const { user } = useAuth();
  const canReadAlerts = hasPermission(user?.role, Permission.ALERT_READ);
  const { data } = useAlerts(1, false, canReadAlerts);
  const unreadCount = data?.unreadCount ?? 0;

  if (!canReadAlerts) return null;

  const ariaLabel = `Thông báo${
    unreadCount > 0 ? `, ${unreadCount} chưa đọc` : ''
  }`;
  const liveMessage =
    unreadCount > 0
      ? `${unreadCount} thông báo chưa đọc`
      : 'Không có thông báo chưa đọc';

  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={ariaLabel}
            className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1.5 transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 pointer-hover:hover:bg-sidebar-accent active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <Bell aria-hidden="true" className="size-4" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[11px] leading-none font-medium text-destructive-foreground"
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent aria-label="Thông báo">
          <AlertPanel />
        </PopoverContent>
      </Popover>
      <span
        className="sr-only"
        role="status"
        aria-label={liveMessage}
        aria-live="polite"
        aria-atomic="true"
      >
        {liveMessage}
      </span>
    </>
  );
}
