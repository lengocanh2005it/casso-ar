import { DraftTone } from '@casso-ar/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  API_BASE_URL: 'http://localhost:3000',
  authTokenManager: {
    getValidAccessToken: vi.fn().mockResolvedValue('token-1'),
  },
}));

import {
  CopilotStreamRequestError,
  deletePinnedPrompt,
  fetchCopilotSettings,
  fetchPinnedPrompts,
  getCopilotConversationMessages,
  listCopilotConversations,
  pinPrompt,
  sendCopilotMessage,
  stopCopilotTurn,
  streamCopilotMessage,
  updateCopilotSettings,
} from './copilot-api';

function sseResponse(events: Array<{ event: string; data: unknown }>) {
  const body = events
    .map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`)
    .join('');
  return new Response(body, { status: 200 });
}

describe('copilot-api', () => {
  beforeEach(() => {
    apiRequest.mockReset();
  });

  it('lists conversations with pagination params', async () => {
    apiRequest.mockResolvedValue({ items: [], total: 0 });

    await listCopilotConversations(2, 10);

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/conversations',
      method: 'GET',
      params: { page: 2, limit: 10 },
    });
  });

  it('forwards a conversation search term with pagination', async () => {
    apiRequest.mockResolvedValue({ items: [], total: 0 });

    await listCopilotConversations(1, 20, 'công nợ');

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/conversations',
      method: 'GET',
      params: { page: 1, limit: 20, search: 'công nợ' },
    });
  });

  it('gets conversation messages by id', async () => {
    apiRequest.mockResolvedValue({ items: [] });

    await getCopilotConversationMessages('c1');

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/conversations/c1/messages',
      method: 'GET',
    });
  });

  it('forwards an abort signal so a Stop can cancel the history read', async () => {
    apiRequest.mockResolvedValue({ items: [] });
    const controller = new AbortController();

    await getCopilotConversationMessages('c1', controller.signal);

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/conversations/c1/messages',
      method: 'GET',
      signal: controller.signal,
    });
  });

  it('streams status, delta, and done events from the SSE response', async () => {
    const doneMessage = {
      id: 'm1',
      role: 'ASSISTANT',
      content: 'Xin chào',
      createdAt: '2026-08-09T00:00:00Z',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'status', data: { text: 'Đang xử lý…' } },
          { event: 'delta', data: { text: 'Xin' } },
          { event: 'delta', data: { text: ' chào' } },
          {
            event: 'done',
            data: { message: doneMessage, pendingAction: null },
          },
        ]),
      ),
    );
    const onEvent = vi.fn();
    const controller = new AbortController();

    await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

    expect(onEvent).toHaveBeenNthCalledWith(1, {
      type: 'status',
      text: 'Đang xử lý…',
    });
    expect(onEvent).toHaveBeenNthCalledWith(2, { type: 'delta', text: 'Xin' });
    expect(onEvent).toHaveBeenNthCalledWith(3, {
      type: 'delta',
      text: ' chào',
    });
    expect(onEvent).toHaveBeenNthCalledWith(4, {
      type: 'done',
      data: { message: doneMessage, pendingAction: null },
    });
    vi.unstubAllGlobals();
  });

  it('skips a malformed SSE chunk instead of forwarding garbage to onEvent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'delta', data: { notText: 'oops' } },
          { event: 'delta', data: { text: 'Xin chào' } },
        ]),
      ),
    );
    const onEvent = vi.fn();
    const controller = new AbortController();

    await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({ type: 'delta', text: 'Xin chào' });
    vi.unstubAllGlobals();
  });

  it('carries the HTTP status on a CopilotStreamRequestError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ errorCode: 'INTERNAL_SERVER_ERROR' }), {
          status: 500,
        }),
      ),
    );
    const controller = new AbortController();

    // A 5xx may arrive after the question was already persisted, so callers
    // need the status to tell it apart from a 4xx that proves nothing was
    // written.
    await expect(
      streamCopilotMessage('c1', 'Xin chào', vi.fn(), controller.signal),
    ).rejects.toMatchObject({ status: 500 });
    vi.unstubAllGlobals();
  });

  it('throws a CopilotStreamRequestError carrying the backend errorCode on a non-ok response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            statusCode: 402,
            errorCode: 'PLAN_LIMIT_EXCEEDED',
            message: 'Đã đạt giới hạn gói FREE; vui lòng nâng cấp để tiếp tục.',
          }),
          { status: 402 },
        ),
      ),
    );
    const controller = new AbortController();

    await expect(
      streamCopilotMessage('c1', 'Xin chào', vi.fn(), controller.signal),
    ).rejects.toMatchObject({
      errorCode: 'PLAN_LIMIT_EXCEEDED',
      message: 'Đã đạt giới hạn gói FREE; vui lòng nâng cấp để tiếp tục.',
    });
    vi.unstubAllGlobals();
  });

  it('reports acceptance once the 2xx response arrives, before reading the stream', async () => {
    const order: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `event: delta\ndata: ${JSON.stringify({ text: 'Xin chào' })}\n\n`,
                ),
              );
              controller.close();
            },
          }),
          { status: 200 },
        ),
      ),
    );
    const controller = new AbortController();

    await streamCopilotMessage(
      'c1',
      'Xin chào',
      () => order.push('delta'),
      controller.signal,
      () => order.push('accepted'),
    );

    // The first delta proves the stream was read: acceptance must already have
    // been reported by then, not after the stream finished.
    expect(order).toEqual(['accepted', 'delta']);
    vi.unstubAllGlobals();
  });

  it('does not report acceptance when the response is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ errorCode: 'VALIDATION_ERROR' }), {
          status: 400,
        }),
      ),
    );
    const onAccepted = vi.fn();
    const controller = new AbortController();

    await expect(
      streamCopilotMessage(
        'c1',
        'Xin chào',
        vi.fn(),
        controller.signal,
        onAccepted,
      ),
    ).rejects.toBeInstanceOf(CopilotStreamRequestError);
    expect(onAccepted).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('exports CopilotStreamRequestError as an Error subclass', () => {
    const error = new CopilotStreamRequestError(
      'msg',
      402,
      'PLAN_LIMIT_EXCEEDED',
    );
    expect(error).toBeInstanceOf(Error);
  });

  it('delivers a stopped event', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'delta', data: { text: 'Xin' } },
          { event: 'stopped', data: {} },
        ]),
      ),
    );
    const onEvent = vi.fn();
    const controller = new AbortController();

    await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

    expect(onEvent).toHaveBeenNthCalledWith(1, { type: 'delta', text: 'Xin' });
    expect(onEvent).toHaveBeenNthCalledWith(2, { type: 'stopped' });
    vi.unstubAllGlobals();
  });

  it('skips an unrecognized SSE event type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'ping', data: {} },
          { event: 'delta', data: { text: 'Xin chào' } },
        ]),
      ),
    );
    const onEvent = vi.fn();
    const controller = new AbortController();

    await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({ type: 'delta', text: 'Xin chào' });
    vi.unstubAllGlobals();
  });

  it('reads the organization Copilot settings', async () => {
    apiRequest.mockResolvedValue({
      defaultTone: 'FIRM',
      defaultLanguage: 'EN',
    });

    await fetchCopilotSettings();

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/settings',
      method: 'GET',
    });
  });

  it('writes the organization Copilot settings with an idempotency key', async () => {
    apiRequest.mockResolvedValue({
      defaultTone: 'POLITE',
      defaultLanguage: null,
    });

    await updateCopilotSettings({
      defaultTone: DraftTone.POLITE,
      defaultLanguage: null,
    });

    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/api/v1/copilot/settings',
        method: 'PATCH',
        data: { defaultTone: 'POLITE', defaultLanguage: null },
        headers: { 'Idempotency-Key': expect.any(String) },
      }),
    );
  });

  it("lists the current user's pinned prompts", async () => {
    apiRequest.mockResolvedValue({ items: [] });

    await fetchPinnedPrompts();

    expect(apiRequest).toHaveBeenCalledWith({
      url: '/api/v1/copilot/pinned-prompts',
      method: 'GET',
    });
  });

  it('pins a prompt with an idempotency key', async () => {
    apiRequest.mockResolvedValue({
      id: 'pin-1',
      content: 'Công nợ quá hạn tháng này?',
      createdAt: '2026-12-19T00:00:00.000Z',
    });

    await pinPrompt('Công nợ quá hạn tháng này?');

    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/api/v1/copilot/pinned-prompts',
        method: 'POST',
        data: { content: 'Công nợ quá hạn tháng này?' },
        headers: { 'Idempotency-Key': expect.any(String) },
      }),
    );
  });

  it('unpins a prompt by id with an idempotency key', async () => {
    apiRequest.mockResolvedValue({ success: true });

    await deletePinnedPrompt('pin-1');

    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/api/v1/copilot/pinned-prompts/pin-1',
        method: 'DELETE',
        headers: { 'Idempotency-Key': expect.any(String) },
      }),
    );
  });

  describe('streamCopilotMessage turnKey and stopCopilotTurn (#551 part 3)', () => {
    it('sends the given turnKey as the Idempotency-Key header', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          sseResponse([
            {
              event: 'done',
              data: { message: { id: 'm1' }, pendingAction: null },
            },
          ]),
        ),
      );
      const controller = new AbortController();

      await streamCopilotMessage(
        'c1',
        'Xin chào',
        vi.fn(),
        controller.signal,
        undefined,
        undefined,
        'my-turn-key-123',
      );

      expect(fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Idempotency-Key': 'my-turn-key-123',
          }),
        }),
      );
      vi.unstubAllGlobals();
    });

    it('generates a random turnKey when none is given', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          sseResponse([
            {
              event: 'done',
              data: { message: { id: 'm1' }, pendingAction: null },
            },
          ]),
        ),
      );
      const controller = new AbortController();

      await streamCopilotMessage('c1', 'Xin chào', vi.fn(), controller.signal);

      expect(fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Idempotency-Key': expect.any(String),
          }),
        }),
      );
      vi.unstubAllGlobals();
    });

    it('stopCopilotTurn sends the right request', async () => {
      apiRequest.mockResolvedValue({ stopped: true });

      const result = await stopCopilotTurn('c1', 'turn-key-abc');

      expect(result).toEqual({ stopped: true });
      expect(apiRequest).toHaveBeenCalledWith({
        url: '/api/v1/copilot/conversations/c1/messages/stream/stop',
        method: 'POST',
        data: { turnKey: 'turn-key-abc' },
      });
    });

    it('delivers a last event without the trailing blank line', async () => {
      // Build a response body with NO trailing \n\n after the last event
      const body =
        'event: delta\ndata: {"text":"Xin"}\n\n' +
        'event: delta\ndata: {"text":" chào"}'; // no trailing \n\n
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(body, { status: 200 })),
      );
      const onEvent = vi.fn();
      const controller = new AbortController();

      await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

      expect(onEvent).toHaveBeenCalledTimes(2);
      expect(onEvent).toHaveBeenNthCalledWith(1, {
        type: 'delta',
        text: 'Xin',
      });
      expect(onEvent).toHaveBeenNthCalledWith(2, {
        type: 'delta',
        text: ' chào',
      });
      vi.unstubAllGlobals();
    });

    it('ignores a truncated last event without throwing', async () => {
      // The last event has a data line but invalid JSON (truncated)
      const body =
        'event: delta\ndata: {"text":"Xin"}\n\n' +
        'event: delta\ndata: {"text":'; // truncated JSON
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(body, { status: 200 })),
      );
      const onEvent = vi.fn();
      const controller = new AbortController();

      await expect(
        streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal),
      ).resolves.toBeUndefined();

      // Only the first (complete) event is delivered
      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(onEvent).toHaveBeenCalledWith({ type: 'delta', text: 'Xin' });
      vi.unstubAllGlobals();
    });

    it('handles Vietnamese multi-byte characters split across chunks', async () => {
      // Encode Vietnamese text with multi-byte UTF-8 characters
      const text = 'Xin chào — công nợ quá hạn';
      const encoded = new TextEncoder().encode(
        `event: delta\ndata: ${JSON.stringify({ text })}\n\n`,
      );
      // Split the encoded bytes into single-byte chunks to simulate
      // multi-byte characters being split across network chunks
      const chunks: Uint8Array[] = [];
      for (let i = 0; i < encoded.length; i++) {
        chunks.push(encoded.slice(i, i + 1));
      }

      const stream = new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(stream, { status: 200 })),
      );
      const onEvent = vi.fn();
      const controller = new AbortController();

      await streamCopilotMessage('c1', 'Xin chào', onEvent, controller.signal);

      expect(onEvent).toHaveBeenCalledTimes(1);
      expect(onEvent).toHaveBeenCalledWith({ type: 'delta', text });
      vi.unstubAllGlobals();
    });
  });

  it('sends which draft fields follow the organization default (#583)', async () => {
    apiRequest.mockResolvedValue({});
    await sendCopilotMessage('conversation-1', 'Soạn nháp', {
      tone: DraftTone.FIRM,
      organizationDefaultFields: ['tone'],
    });
    await sendCopilotMessage('conversation-1', 'Soạn nháp', {
      tone: DraftTone.FIRM,
      organizationDefaultFields: [],
    });
    expect(apiRequest.mock.calls.map(([config]) => config.data)).toEqual([
      {
        content: 'Soạn nháp',
        tone: 'FIRM',
        organizationDefaultFields: ['tone'],
      },
      { content: 'Soạn nháp', tone: 'FIRM' },
    ]);
  });
});
