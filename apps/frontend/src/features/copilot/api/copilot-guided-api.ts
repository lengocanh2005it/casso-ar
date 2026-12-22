import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-client';
import type {
  CopilotMessage,
  GuidedCustomer,
  GuidedEventData,
  GuidedPage,
  GuidedReceivable,
  OrganizationDefaultField,
} from '../types';
import type { CopilotTurnResult } from './copilot-api';

export function fetchGuidedCustomers(search = '', page = 1, limit = 20) {
  return apiRequest<GuidedPage<GuidedCustomer>>({
    url: '/api/v1/copilot/guided/customers',
    method: 'GET',
    params: { search, page, limit },
  });
}
export function fetchGuidedReceivables(
  customerId: string,
  search = '',
  page = 1,
  limit = 20,
) {
  return apiRequest<GuidedPage<GuidedReceivable>>({
    url: `/api/v1/copilot/guided/customers/${customerId}/receivables`,
    method: 'GET',
    params: { search, page, limit },
  });
}
export function recordGuidedEvent(
  conversationId: string,
  event: GuidedEventData,
) {
  return apiRequest<CopilotMessage>({
    url: `/api/v1/copilot/conversations/${conversationId}/guided-events`,
    method: 'POST',
    data: event,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}
export function createGuidedDraft(
  conversationId: string,
  input: {
    flowId: string;
    customerId: string;
    receivableId: string;
    tone?: DraftTone | null;
    language?: DraftLanguage | null;
    organizationDefaultFields?: OrganizationDefaultField[];
  },
) {
  return apiRequest<CopilotTurnResult>({
    url: `/api/v1/copilot/conversations/${conversationId}/guided-draft`,
    method: 'POST',
    data: input,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}
export function useGuidedCustomers(search: string, page: number, limit = 20) {
  return useQuery({
    queryKey: ['guided-customers', search, page, limit],
    queryFn: () => fetchGuidedCustomers(search, page, limit),
  });
}
export function useGuidedReceivables(
  customerId: string,
  search: string,
  page: number,
  limit = 20,
) {
  return useQuery({
    queryKey: ['guided-receivables', customerId, search, page, limit],
    queryFn: () => fetchGuidedReceivables(customerId, search, page, limit),
    enabled: Boolean(customerId),
  });
}
