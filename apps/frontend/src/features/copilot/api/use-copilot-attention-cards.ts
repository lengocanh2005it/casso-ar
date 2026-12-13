import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import type { CopilotAttentionCard } from '../types';

export function fetchCopilotAttentionCards(): Promise<CopilotAttentionCard[]> {
  return apiRequest<CopilotAttentionCard[]>({
    url: '/api/v1/copilot/attention-cards',
    method: 'GET',
  });
}

export function useCopilotAttentionCards(enabled: boolean) {
  return useQuery({
    queryKey: ['copilot-attention-cards'],
    queryFn: fetchCopilotAttentionCards,
    enabled,
    staleTime: 60_000,
  });
}
