import { apiRequest } from '@/lib/api-client';
import type {
  CopilotDraft,
  CopilotDraftChoiceInput,
  CopilotDraftRegeneration,
  CopilotDraftStatus,
  CopilotDraftsPage,
  CopilotPendingAction,
} from '../types';

export function fetchCopilotDrafts(
  page: number,
  limit: number,
  status?: CopilotDraftStatus,
  search?: string,
): Promise<CopilotDraftsPage> {
  return apiRequest<CopilotDraftsPage>({
    url: '/api/v1/copilot/drafts',
    method: 'GET',
    params: {
      page,
      limit,
      ...(status ? { status } : {}),
      ...(search ? { search } : {}),
    },
  });
}

export function reopenCopilotDraft(
  id: string,
): Promise<{ conversationId: string; pendingAction: CopilotPendingAction }> {
  return apiRequest<{
    conversationId: string;
    pendingAction: CopilotPendingAction;
  }>({
    url: `/api/v1/copilot/drafts/${id}/reopen`,
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export interface UpdateCopilotDraftInput {
  subject?: string;
  bodyHtml?: string;
  tone?: CopilotDraft['tone'];
  language?: CopilotDraft['language'];
}

export function updateCopilotDraft(
  id: string,
  input: UpdateCopilotDraftInput,
): Promise<CopilotDraft> {
  return apiRequest<CopilotDraft>({
    url: `/api/v1/copilot/drafts/${id}`,
    method: 'PATCH',
    data: input,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function regenerateCopilotDraft(
  id: string,
  input: CopilotDraftChoiceInput,
): Promise<CopilotDraftRegeneration> {
  return apiRequest<CopilotDraftRegeneration>({
    url: `/api/v1/copilot/drafts/${id}/regenerate`,
    method: 'POST',
    data: {
      ...(input.tone ? { tone: input.tone } : {}),
      ...(input.language ? { language: input.language } : {}),
    },
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function deleteCopilotDraft(id: string): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>({
    url: `/api/v1/copilot/drafts/${id}`,
    method: 'DELETE',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}
