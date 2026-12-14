import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AdminSidebar } from '@/features/admin/components/admin-sidebar';
import { MobileSidebarWrapper } from './mobile-sidebar';
import { ThemeToggle } from './theme-toggle';

export function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();

  // Same route-change focus contract as AppLayout: navigation swaps the
  // page under a persistent shell, so land focus on main like a fresh load.
  const mainRef = useRef<HTMLElement>(null);
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    if (lastPathnameRef.current === pathname) return;
    lastPathnameRef.current = pathname;
    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = 0;
    main.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <a
        href="#admin-main-content"
        className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-2 focus-visible:left-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-background focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:shadow-card"
      >
        Đi tới nội dung
      </a>
      <div className="flex h-dvh w-full overflow-hidden bg-app-canvas print:h-auto print:overflow-visible print:bg-white">
        <div className="hidden h-full print:hidden md:block">
          <AdminSidebar
            collapsed={collapsed}
            onToggleCollapsed={() => setCollapsed((v) => !v)}
          />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <nav
            aria-label="Thanh điều hướng quản trị di động"
            className="flex items-center gap-3 border-b border-border px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] print:hidden md:hidden"
          >
            <MobileSidebarWrapper mainContentId="admin-main-content">
              <AdminSidebar />
            </MobileSidebarWrapper>
            <span
              className="text-base font-semibold text-primary"
              translate="no"
            >
              Casso Admin
            </span>
            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle className="pointer-hover:hover:bg-accent" />
            </div>
          </nav>

          <main
            ref={mainRef}
            id="admin-main-content"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: an empty page has nothing else to focus, so this is how a keyboard scrolls it
            tabIndex={0}
            className="min-h-0 flex-1 scroll-py-2 overflow-auto bg-app-canvas p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring print:overflow-visible print:bg-white md:p-6 xl:p-8"
          >
            <div className="mx-auto w-full min-h-full max-w-[1600px]">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </>
  );
}
