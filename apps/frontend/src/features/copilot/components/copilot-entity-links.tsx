import { Permission } from '@casso-ar/shared-types';
import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import type { CopilotEntityReference } from '../types';

/**
 * One screen per reference type plus the permission that screen requires.
 * The backend sends only a type, an id and a readable label; the route and
 * the permission gate live here, so a link is never rendered for a screen
 * the user cannot open.
 */
const REFERENCE_TARGETS: Record<
  CopilotEntityReference['type'],
  { to: (id: string) => string; permission: Permission }
> = {
  RECEIVABLE: {
    to: (id) => `/receivables/${id}`,
    permission: Permission.RECEIVABLE_READ,
  },
  CUSTOMER: {
    to: (id) => `/customers/${id}`,
    permission: Permission.CUSTOMER_READ,
  },
  EXCEPTION_QUEUE: {
    to: () => '/exceptions',
    permission: Permission.PAYMENT_ALLOCATE,
  },
};

export function CopilotEntityLinks({
  references,
}: {
  references: CopilotEntityReference[];
}) {
  const { user } = useAuth();
  const visible = references.filter((reference) =>
    hasPermission(
      user?.role ?? null,
      REFERENCE_TARGETS[reference.type].permission,
    ),
  );
  if (visible.length === 0) return null;

  return (
    <ul
      className="flex flex-wrap gap-1.5"
      aria-label="Liên kết tới màn hình liên quan"
    >
      {visible.map((reference) => (
        <li key={`${reference.type}:${reference.id}`}>
          <Link
            to={REFERENCE_TARGETS[reference.type].to(reference.id)}
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs leading-5 text-foreground/90 underline-offset-2 transition-colors duration-150 hover:bg-accent hover:text-accent-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <span className="line-clamp-1">{reference.label}</span>
            <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
