import { Permission } from '@casso-ar/shared-types';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { StatusSurface } from '@/components/ui/status-surface';
import { useAuth } from '@/contexts/auth-context';
import { useAlertsStream } from '@/features/alerts/api/use-alerts-stream';
import { AlertBell } from '@/features/alerts/components/alert-bell';
import { hasPermission } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import { MobileSidebarWrapper } from './mobile-sidebar';
import { Sidebar } from './sidebar';
import { ThemeToggle } from './theme-toggle';

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { user } = useAuth();
  const { pathname } = useLocation();
  useAlertsStream(
    user && hasPermission(user.role, Permission.ALERT_READ)
      ? `${user.id}:${user.organizationId}`
      : null,
  );

  // Route changes swap the page under a persistent shell: without moving
  // focus, keyboard/screen-reader users stay on the nav link they clicked
  // (or lose focus entirely when it unmounts) while the new page renders.
  // Land focus on main and reset its scroll, like a fresh document load.
  const mainRef = useRef<HTMLElement>(null);
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    // Compare against the last seen path rather than a first-run flag:
    // StrictMode double-invokes effects in dev, which would burn the flag
    // and steal focus on the second pass.
    if (lastPathnameRef.current === pathname) return;
    lastPathnameRef.current = pathname;
    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = 0;
    main.focus({ preventScroll: true });
  }, [pathname]);

  // Every page grows past the viewport by default (min-h-full) so main's
  // own overflow-auto scrolling keeps its bottom padding visible. Copilot
  // is the one route that wants an exact-fit shell instead — its internal
  // panels need a definite height to fill (see copilot-page.tsx), not a
  // page that grows with (or shrinks to) chat content.
  const fillsExactHeight = pathname.startsWith('/copilot');

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-background focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:shadow-card"
      >
        Đi tới nội dung
      </a>
      <div className="fixed inset-0 flex h-dvh w-full overflow-hidden bg-app-canvas print:static print:h-auto print:overflow-visible print:bg-white">
        <div className="hidden h-full print:hidden md:block">
          <Sidebar
            collapsed={collapsed}
            onToggleCollapsed={() => setCollapsed((v) => !v)}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <nav
            data-testid="mobile-app-header"
            aria-label="Thanh điều hướng di động"
            className="flex items-center gap-3 border-b border-border px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:hidden"
          >
            <MobileSidebarWrapper />
            <span className="text-base font-semibold text-primary">
              Casso AR
            </span>
            <div className="ml-auto flex items-center gap-1">
              <AlertBell />
              <ThemeToggle className="pointer-hover:hover:bg-accent" />
            </div>
          </nav>

          <main
            ref={mainRef}
            id="main-content"
            tabIndex={-1}
            className="min-h-0 flex-1 scroll-py-2 overflow-auto bg-app-canvas p-4 outline-none print:overflow-visible print:bg-white md:p-6 xl:p-8"
          >
            <div
              className={cn(
                'mx-auto w-full max-w-[1600px]',
                fillsExactHeight ? 'flex h-full flex-col' : 'min-h-full',
              )}
            >
              {user &&
                !user.bankingLinked &&
                pathname !== '/bank-connections' && (
                  <StatusSurface
                    tone="warning"
                    role="status"
                    className="mb-4 flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-4 sm:py-3"
                  >
                    {/* On phones this banner used to take ~a quarter of the
                      screen on every page; keep only the headline + action. */}
                    <div>
                      <p className="font-medium">
                        Tổ chức chưa có kết nối ngân hàng đang hoạt động.
                      </p>
                      <p className="max-sm:hidden">
                        Tự động đồng bộ giao dịch hiện không khả dụng.
                      </p>
                    </div>
                    {hasPermission(
                      user.role,
                      Permission.BANK_CONNECTION_MANAGE,
                    ) ? (
                      <Link
                        to="/bank-connections"
                        className="inline-flex min-h-10 items-center font-medium underline underline-offset-4 transition-colors pointer-hover:hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        Quản lý kết nối ngân hàng
                      </Link>
                    ) : (
                      <p>
                        Liên hệ chủ sở hữu hoặc quản lý tài chính để kết nối
                        ngân hàng.
                      </p>
                    )}
                  </StatusSurface>
                )}
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
