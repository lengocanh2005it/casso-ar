import { Permission } from '@casso-ar/shared-types';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { apiRequest } from '@/lib/api-client';
import { hasPermission } from '@/lib/rbac';

interface ReviewCountResponse {
  count: number;
}

export function useReviewCount() {
  const { user } = useAuth();

  return useQuery({
    // The endpoint refuses roles that cannot allocate; asking would only
    // put an error on their dashboard.
    enabled: hasPermission(user?.role ?? null, Permission.PAYMENT_ALLOCATE),
    queryKey: ['exceptions', 'review-count'],
    queryFn: () =>
      apiRequest<ReviewCountResponse>({
        url: '/api/v1/bank-transactions/pending-review-count',
        method: 'GET',
      }),
    select: (data) => data.count,
    refetchInterval: 60_000,
  });
}
