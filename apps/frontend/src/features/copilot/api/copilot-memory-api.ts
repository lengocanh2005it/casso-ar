import { apiRequest } from '@/lib/api-client';

export interface CopilotMemory {
  id: string;
  content: string;
  appliesToCustomer: boolean;
  // Null for a general entry, or for a customer the user may no longer see.
  customerName: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface CopilotMemoriesResponse {
  items: CopilotMemory[];
  limit: number;
}

const MEMORIES_URL = '/api/v1/copilot/memories';

function write(url: string, method: 'POST' | 'DELETE') {
  return apiRequest<{ success: boolean }>({
    url,
    method,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function fetchCopilotMemories(): Promise<CopilotMemoriesResponse> {
  return apiRequest<CopilotMemoriesResponse>({
    url: MEMORIES_URL,
    method: 'GET',
  });
}

export const deleteCopilotMemory = (id: string) =>
  write(`${MEMORIES_URL}/${id}`, 'DELETE');

export const deleteAllCopilotMemories = () => write(MEMORIES_URL, 'DELETE');

export const undoCopilotMemory = (id: string) =>
  write(`${MEMORIES_URL}/${id}/undo`, 'POST');
