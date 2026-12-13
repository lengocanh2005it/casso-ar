import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import type {
  CopilotAttentionCard,
  CopilotAttentionCardSource,
} from '../types';

type AttentionCardKindPath = 'exception-queue' | 'largest-overdue' | 'top-risk';

function fetchAttentionCard(
  path: AttentionCardKindPath,
): Promise<CopilotAttentionCard> {
  return apiRequest<CopilotAttentionCard>({
    url: `/api/v1/copilot/attention-cards/${path}`,
    method: 'GET',
  });
}

function useAttentionCard(path: AttentionCardKindPath, enabled: boolean) {
  return useQuery({
    queryKey: ['copilot-attention-card', path],
    queryFn: () => fetchAttentionCard(path),
    enabled,
    staleTime: 60_000,
  });
}

export function toAttentionSource(
  kind: CopilotAttentionCard['kind'],
  query: UseQueryResult<CopilotAttentionCard>,
): CopilotAttentionCardSource {
  if (query.isPending) return { kind, status: 'loading' };
  if (query.isError || !query.data || query.data.status === 'error')
    return { kind, status: 'error' };
  return { kind, status: query.data.status, card: query.data };
}

// One query per card source: a slow risk ranking must not hold the
// Exception Queue or overdue cards in a loading state.
export function useCopilotAttentionCards({
  enabled,
  canViewExceptions,
}: {
  enabled: boolean;
  canViewExceptions: boolean;
}) {
  const exceptionQueue = useAttentionCard(
    'exception-queue',
    enabled && canViewExceptions,
  );
  const largestOverdue = useAttentionCard('largest-overdue', enabled);
  const topRisk = useAttentionCard('top-risk', enabled);

  return {
    sources: [
      canViewExceptions
        ? toAttentionSource('EXCEPTION_QUEUE', exceptionQueue)
        : null,
      toAttentionSource('LARGEST_OVERDUE', largestOverdue),
      toAttentionSource('TOP_RISK', topRisk),
    ] satisfies Array<CopilotAttentionCardSource | null>,
  };
}
