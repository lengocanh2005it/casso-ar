import type { LucideIcon } from 'lucide-react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Logo } from '@/components/logo';
import { TooltipLabel } from '@/components/shared/tooltip-label';
import { cn } from '@/lib/utils';

export interface SidebarShellItem {
  to: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
  locked?: boolean;
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-medium text-destructive-foreground">
      {count > 99 ? '99+' : count}
    </span>
  );
}

interface SidebarShellProps {
  items: SidebarShellItem[];
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  footer?: ReactNode;
  navLabel?: string;
  activePath?: string;
  widthClassName?: string;
  className?: string;
}

export function SidebarShell({
  items,
  collapsed = false,
  onToggleCollapsed,
  footer,
  navLabel = 'Điều hướng chính',
  activePath,
  widthClassName,
  className,
}: SidebarShellProps) {
  const { pathname } = useLocation();

  return (
    <aside
      className={cn(
        'flex h-full max-w-full flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-in-out motion-reduce:transition-none',
        // A landscape phone: header and footer would leave the menu four rows,
        // so the whole sidebar scrolls as one.
        '[@media(max-height:500px)]:overflow-y-auto',
        collapsed ? 'w-16 [scrollbar-width:none]' : (widthClassName ?? 'w-64'),
        className,
      )}
    >
      {collapsed ? (
        <div className="flex flex-col items-center gap-1 px-4 py-4">
          <Logo variant="icon" className="h-7 w-7" />
          {onToggleCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1.5 transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 pointer-hover:hover:bg-sidebar-accent active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label="Mở rộng sidebar"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between px-4 py-4">
          <Logo className="h-7" wordmarkClassName="text-primary" />
          {onToggleCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1.5 transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 pointer-hover:hover:bg-sidebar-accent active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label="Thu gọn sidebar"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
      )}

      <nav
        aria-label={navLabel}
        className={cn(
          'min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-1',
          '[@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible',
          // A classic scrollbar takes 15px of the 64px rail and pushes every
          // icon off-center. It still scrolls by wheel and keyboard.
          collapsed && '[scrollbar-width:none]',
        )}
      >
        {items.map((item) => {
          const Icon = item.icon;
          const previewActive = activePath === item.to;
          const baseLinkClassName = collapsed
            ? 'flex min-h-11 items-center justify-center rounded-md px-2 py-2 text-sm text-sidebar-foreground/80 transition-[background-color,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none pointer-hover:hover:bg-primary/5 pointer-hover:hover:text-primary'
            : 'flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/80 transition-[background-color,color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none pointer-hover:hover:bg-primary/5 pointer-hover:hover:text-primary';
          const activeLinkClassName =
            'bg-primary/10 font-medium text-primary ring-1 ring-inset ring-primary/15';
          const linkContent = (
            <>
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {!collapsed && (
                <span className="min-w-0 truncate">{item.label}</span>
              )}
              {!collapsed && item.badgeCount !== undefined && (
                <Badge count={item.badgeCount} />
              )}
              {!collapsed && item.locked && (
                <Lock
                  aria-hidden="true"
                  className="ml-auto size-3.5 text-muted-foreground"
                />
              )}
            </>
          );
          return (
            <TooltipLabel
              key={item.to}
              // Only a collapsed rail hides the label, so only then does the
              // reader need it back.
              label={collapsed ? item.label : undefined}
              side="right"
            >
              {activePath ? (
                <Link
                  to={item.to}
                  aria-label={collapsed ? item.label : undefined}
                  aria-current={previewActive ? 'page' : undefined}
                  className={cn(
                    baseLinkClassName,
                    previewActive && activeLinkClassName,
                  )}
                >
                  {linkContent}
                </Link>
              ) : (
                // A function className breaks under TooltipTrigger's asChild:
                // Slot merges props by calling it with its own state, which has
                // no isActive, so the link lost every class and collapsed to
                // inline. Resolve it to a string here, matching NavLink's own
                // active rule (exact path or a descendant route).
                <NavLink
                  to={item.to}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    baseLinkClassName,
                    (pathname === item.to ||
                      pathname.startsWith(`${item.to}/`)) &&
                      activeLinkClassName,
                  )}
                >
                  {linkContent}
                </NavLink>
              )}
            </TooltipLabel>
          );
        })}
      </nav>

      {footer}
    </aside>
  );
}
