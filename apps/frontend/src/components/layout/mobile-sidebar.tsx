import { Menu, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Sidebar } from './sidebar';

export function MobileSidebarWrapper({
  children = <Sidebar />,
  mainContentId = 'main-content',
}: {
  children?: ReactNode;
  mainContentId?: string;
}) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  // Navigation from a menu link changes the route but not this state —
  // without closing here the drawer stays open over the new page.
  const navigatedRef = useRef(false);
  const lastPathnameRef = useRef(pathname);
  useEffect(() => {
    // Compare against the last seen path rather than a first-run flag:
    // StrictMode double-invokes effects in dev, which would burn the flag
    // and wrongly suppress focus-restore on the next manual close.
    if (lastPathnameRef.current === pathname) return;
    lastPathnameRef.current = pathname;
    navigatedRef.current = true;
    setOpen(false);
  }, [pathname]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-md p-2 transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 pointer-hover:hover:bg-accent active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:hidden"
          aria-label="Mở menu điều hướng"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="w-64 max-w-[calc(100vw-1rem)] px-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        onCloseAutoFocus={(event) => {
          // A navigation close must not bounce focus back to the trigger.
          // The layout's own route-change focus runs while this dialog is
          // still trapping focus, so land on main from here instead — the
          // one moment the trap is guaranteed released. Manual closes
          // (Escape/overlay) keep Radix's restore-to-trigger behaviour.
          if (navigatedRef.current) {
            navigatedRef.current = false;
            event.preventDefault();
            document
              .getElementById(mainContentId)
              ?.focus({ preventScroll: true });
          }
        }}
      >
        <SheetClose
          aria-label="Đóng menu điều hướng"
          className="absolute top-2 right-2 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-md transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100 pointer-hover:hover:bg-accent active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X aria-hidden="true" className="size-5" />
        </SheetClose>
        {children}
      </SheetContent>
    </Sheet>
  );
}
