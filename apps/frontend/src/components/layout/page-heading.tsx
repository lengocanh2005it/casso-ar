import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { HeaderIcon, type HeaderIconTone } from './header-icon';

interface PageHeadingProps {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  tone?: HeaderIconTone;
  actions?: ReactNode;
  className?: string;
}

export function PageHeading({
  eyebrow,
  title,
  description,
  icon: Icon,
  tone,
  actions,
  className,
}: PageHeadingProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 animate-fade-up flex-col items-start justify-between gap-4 motion-reduce:animate-none sm:flex-row sm:flex-wrap sm:items-center',
        className,
      )}
    >
      <div className="flex min-w-0 max-w-full items-center gap-3">
        {Icon && <HeaderIcon icon={Icon} tone={tone} />}
        <div className="min-w-0 break-words">
          <p className="text-xs font-semibold tracking-[0.06em] text-primary uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-1 text-balance text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 text-pretty text-sm text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {actions && <div className="max-w-full max-sm:w-full">{actions}</div>}
    </div>
  );
}
