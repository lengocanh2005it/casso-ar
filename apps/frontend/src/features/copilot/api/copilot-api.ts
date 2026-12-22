import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { useQuery } from '@tanstack/react-query';
import { API_BASE_URL, apiRequest, authTokenManager } from '@/lib/api-client';
import type {
  BatchConfirmResult,
  CopilotConversationsPage,
  CopilotDraftChoiceInput,
  CopilotMessage,
  CopilotPendingAction,
} from '../types';

export interface CopilotTurnResult {
  message: CopilotMessage;
  pendingAction: CopilotPendingAction | null;
  pendingActions?: CopilotPendingAction[];
}

export interface CopilotUsage {
  turnsUsed: number;
  turnsLimit: number;
  periodStart: string;
  periodEnd: string;
}

export function fetchCopilotUsage(): Promise<CopilotUsage> {
  return apiRequest<CopilotUsage>({
    url: '/api/v1/copilot/usage',
    method: 'GET',
  });
}

export function useCopilotUsage() {
  return useQuery({
    queryKey: ['copilot-usage'],
    queryFn: fetchCopilotUsage,
  });
}

export function sendCopilotMessage(
  conversationId: string,
  content: string,
  draftChoice?: CopilotDraftChoiceInput,
): Promise<CopilotTurnResult> {
  return apiRequest<CopilotTurnResult>({
    url: `/api/v1/copilot/conversations/${conversationId}/messages`,
    method: 'POST',
    data: {
      content,
      ...(draftChoice?.tone ? { tone: draftChoice.tone } : {}),
      ...(draftChoice?.language ? { language: draftChoice.language } : {}),
      ...(draftChoice?.organizationDefaultFields?.length
        ? { organizationDefaultFields: draftChoice.organizationDefaultFields }
        : {}),
    },
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function confirmCopilotAction(
  actionId: string,
): Promise<{ reminderExecutionId: string }> {
  return apiRequest<{ reminderExecutionId: string }>({
    url: `/api/v1/copilot/actions/${actionId}/confirm`,
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function confirmCopilotActionsBatch(
  actionIds: string[],
  idempotencyKey: string = crypto.randomUUID(),
): Promise<BatchConfirmResult> {
  return apiRequest<BatchConfirmResult>({
    url: '/api/v1/copilot/actions/batch-confirm',
    method: 'POST',
    data: { actionIds },
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export function cancelCopilotAction(
  actionId: string,
): Promise<CopilotPendingAction> {
  return apiRequest<CopilotPendingAction>({
    url: `/api/v1/copilot/actions/${actionId}/cancel`,
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function listCopilotConversations(
  page = 1,
  limit = 20,
  search?: string,
): Promise<CopilotConversationsPage> {
  return apiRequest<CopilotConversationsPage>({
    url: '/api/v1/copilot/conversations',
    method: 'GET',
    params: { page, limit, ...(search ? { search } : {}) },
  });
}

export interface CopilotSettings {
  defaultTone: DraftTone | null;
  defaultLanguage: DraftLanguage | null;
}

export interface PinnedPrompt {
  id: string;
  content: string;
  createdAt: string;
}

export interface PinnedPromptsPage {
  items: PinnedPrompt[];
}

export function fetchCopilotSettings(): Promise<CopilotSettings> {
  return apiRequest<CopilotSettings>({
    url: '/api/v1/copilot/settings',
    method: 'GET',
  });
}

export function updateCopilotSettings(
  input: Partial<CopilotSettings>,
): Promise<CopilotSettings> {
  return apiRequest<CopilotSettings>({
    url: '/api/v1/copilot/settings',
    method: 'PATCH',
    data: input,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function fetchPinnedPrompts(): Promise<PinnedPromptsPage> {
  return apiRequest<PinnedPromptsPage>({
    url: '/api/v1/copilot/pinned-prompts',
    method: 'GET',
  });
}

export function pinPrompt(content: string): Promise<PinnedPrompt> {
  return apiRequest<PinnedPrompt>({
    url: '/api/v1/copilot/pinned-prompts',
    method: 'POST',
    data: { content },
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function deletePinnedPrompt(id: string): Promise<{ success: boolean }> {
  return apiRequest<{ success: boolean }>({
    url: `/api/v1/copilot/pinned-prompts/${id}`,
    method: 'DELETE',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
  });
}

export function getCopilotConversationMessages(
  conversationId: string,
  signal?: AbortSignal,
): Promise<{
  items: CopilotMessage[];
  pendingAction?: CopilotPendingAction | null;
  pendingActions?: CopilotPendingAction[];
}> {
  return apiRequest<{
    items: CopilotMessage[];
    pendingAction?: CopilotPendingAction | null;
    pendingActions?: CopilotPendingAction[];
  }>({
    url: `/api/v1/copilot/conversations/${conversationId}/messages`,
    method: 'GET',
    ...(signal ? { signal } : {}),
  });
}

export type CopilotStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      data: {
        message: CopilotMessage;
        pendingAction: CopilotPendingAction | null;
        pendingActions?: CopilotPendingAction[];
      };
    }
  | { type: 'error'; errorCode: string; message: string }
  | { type: 'stopped' };

export class CopilotStreamRequestError extends Error {
  errorCode?: string;
  status: number;

  constructor(message: string, status: number, errorCode?: string) {
    super(message);
    this.name = 'CopilotStreamRequestError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

// Only this callback proves the turn was accepted. A failure before it is an
// UNKNOWN outcome, not proof of anything: the backend persists (and bills) the
// message before it flushes the SSE headers, so a connection that dies on the
// way back looks identical to one that never arrived. Callers must reconcile
// such a failure against the conversation history.
type OnAccepted = () => void;

export async function streamCopilotMessage(
  conversationId: string,
  content: string,
  onEvent: (event: CopilotStreamEvent) => void,
  signal: AbortSignal,
  onAccepted?: OnAccepted,
  draftChoice?: CopilotDraftChoiceInput,
  turnKey: string = crypto.randomUUID(),
): Promise<void> {
  const token = await authTokenManager.getValidAccessToken();
  const response = await fetch(
    `${API_BASE_URL}/api/v1/copilot/conversations/${conversationId}/messages/stream`,
    {
      method: 'POST',
      credentials: 'include',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': turnKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        content,
        ...(draftChoice?.tone ? { tone: draftChoice.tone } : {}),
        ...(draftChoice?.language ? { language: draftChoice.language } : {}),
        ...(draftChoice?.organizationDefaultFields?.length
          ? { organizationDefaultFields: draftChoice.organizationDefaultFields }
          : {}),
      }),
    },
  );
  if (!response.ok || !response.body) {
    const body: unknown = await response.json().catch(() => null);
    const errorCode =
      isRecord(body) && typeof body.errorCode === 'string'
        ? body.errorCode
        : undefined;
    const message =
      isRecord(body) && typeof body.message === 'string'
        ? body.message
        : `Copilot stream failed with status ${response.status}`;
    throw new CopilotStreamRequestError(message, response.status, errorCode);
  }

  onAccepted?.();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  // Parses one raw SSE event block into a CopilotStreamEvent. Returns null
  // for malformed or truncated events — they are dropped, not thrown.
  const parseRawEvent = (rawEvent: string): CopilotStreamEvent | null => {
    const lines = rawEvent.split('\n');
    const eventLine = lines.find((line) => line.startsWith('event: '));
    const dataLine = lines.find((line) => line.startsWith('data: '));
    if (!eventLine || !dataLine) return null;
    const type = eventLine.slice('event: '.length);
    try {
      const rawData: unknown = JSON.parse(dataLine.slice('data: '.length));
      return toCopilotStreamEvent(type, rawData);
    } catch {
      return null;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let separatorIndex = buffer.indexOf('\n\n');
    while (separatorIndex !== -1) {
      const rawEvent = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);
      const event = parseRawEvent(rawEvent);
      if (event) onEvent(event);
      separatorIndex = buffer.indexOf('\n\n');
    }
  }

  // Flush the decoder and handle any remaining buffered event. A last event
  // without a trailing blank line is still delivered; a truncated one is
  // ignored.
  buffer += decoder.decode();
  if (buffer.trim()) {
    const event = parseRawEvent(buffer);
    if (event) onEvent(event);
  }
}

export function stopCopilotTurn(
  conversationId: string,
  turnKey: string,
): Promise<{ stopped: boolean }> {
  return apiRequest<{ stopped: boolean }>({
    url: `/api/v1/copilot/conversations/${conversationId}/messages/stream/stop`,
    method: 'POST',
    data: { turnKey },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// SSE chunks cross a network boundary — a truncated or unexpected payload
// here should be dropped, not forwarded as a garbage event or thrown as an
// unhandled exception that would kill the whole stream-reading loop.
function toCopilotStreamEvent(
  type: string,
  data: unknown,
): CopilotStreamEvent | null {
  if (!isRecord(data)) return null;

  if (type === 'status' || type === 'delta') {
    return typeof data.text === 'string' ? { type, text: data.text } : null;
  }
  if (type === 'done') {
    return isRecord(data.message) && 'id' in data.message
      ? {
          type: 'done',
          data: data as {
            message: CopilotMessage;
            pendingAction: CopilotPendingAction | null;
            pendingActions?: CopilotPendingAction[];
          },
        }
      : null;
  }
  if (type === 'error') {
    return typeof data.errorCode === 'string' &&
      typeof data.message === 'string'
      ? { type: 'error', errorCode: data.errorCode, message: data.message }
      : null;
  }
  if (type === 'stopped') {
    return { type: 'stopped' };
  }
  return null;
}
