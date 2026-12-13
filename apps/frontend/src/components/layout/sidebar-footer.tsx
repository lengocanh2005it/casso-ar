import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { InitialsAvatar } from '@/components/shared/initials-avatar';
import { useAuth } from '@/contexts/auth-context';
import { AlertBell } from '@/features/alerts/components/alert-bell';
import { ProfileDialog } from './profile-dialog';
import { ThemeToggle } from './theme-toggle';

export function SidebarFooter({ collapsed }: { collapsed: boolean }) {
  const { user, logout } = useAuth();
  const [profileOpen, setProfileOpen] = useState(false);

  if (!user) return null;

  if (collapsed) {
    return (
      <>
        <div className="flex flex-col items-center gap-2 border-t border-sidebar-border px-2 py-3">
          {/* Desktop counterpart of the mobile header bell; the mobile
              drawer renders this footer too, so keep it md+ only. */}
          <div className="hidden md:block">
            <AlertBell />
          </div>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="flex min-h-11 min-w-11 w-full items-center justify-center rounded-md p-1.5 transition-[background-color] duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            aria-label="Xem thông tin tài khoản"
          >
            <InitialsAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              size="sm"
            />
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-11 min-w-11 w-full items-center justify-center rounded-md p-1.5 transition-[background-color,color] duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:bg-destructive/5 pointer-hover:hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            aria-label="Đăng xuất"
          >
            <LogOut className="size-4" />
          </button>
        </div>
        <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
      </>
    );
  }

  return (
    <>
      <div className="space-y-2 border-t border-sidebar-border px-4 py-3">
        <button
          type="button"
          onClick={() => setProfileOpen(true)}
          className="flex min-h-11 w-full items-center gap-3 rounded-md text-left transition-[background-color] duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          aria-label="Xem thông tin tài khoản"
        >
          <InitialsAvatar
            name={user.name}
            avatarUrl={user.avatarUrl}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user.email}
            </p>
          </div>
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground transition-[background-color,color] duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:bg-destructive/5 pointer-hover:hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <LogOut className="size-4 shrink-0" />
            Đăng xuất
          </button>
          {/* Desktop counterpart of the mobile header bell; the mobile
              drawer renders this footer too, so keep it md+ only. */}
          <div className="hidden shrink-0 md:block">
            <AlertBell />
          </div>
          <ThemeToggle className="shrink-0" />
        </div>
      </div>
      <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} />
    </>
  );
}
