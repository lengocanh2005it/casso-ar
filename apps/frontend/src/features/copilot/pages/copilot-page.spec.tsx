import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authTokenManager } from '@/lib/api-client';
import { hoverTooltip } from '@/test/tooltip';
import { CopilotPage } from './copilot-page';

const { apiRequest, mockUseAuth } = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  mockUseAuth: vi.fn((): { user: Record<string, unknown> } => ({
    user: { role: 'FINANCE_MANAGER', subscriptionPlan: 'STARTER' },
  })),
}));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  API_BASE_URL: 'http://localhost:3000',
  authTokenManager: {
    getValidAccessToken: vi.fn().mockResolvedValue('token-1'),
  },
}));
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => mockUseAuth(),
}));

const USAGE = {
  turnsUsed: 0,
  turnsLimit: 50,
  periodStart: '2026-08-01T00:00:00Z',
  periodEnd: '2026-09-01T00:00:00Z',
};
const CONVERSATIONS_PAGE = { items: [], total: 0 };
const EMPTY_DRAFTS_PAGE = { items: [], total: 0 };

const ATTENTION_CARD_BASE = {
  count: null,
  customerName: null,
  invoiceNumber: null,
  remainingAmount: null,
  dueDate: null,
  riskScore: null,
  riskBand: null,
  reasons: [],
};
const ATTENTION_CARDS: Record<string, unknown> = {
  '/api/v1/copilot/attention-cards/exception-queue': {
    ...ATTENTION_CARD_BASE,
    kind: 'EXCEPTION_QUEUE',
    status: 'empty',
    count: 0,
    prompt: 'Exception Queue?',
  },
  '/api/v1/copilot/attention-cards/largest-overdue': {
    ...ATTENTION_CARD_BASE,
    kind: 'LARGEST_OVERDUE',
    status: 'ready',
    prompt: 'Phân tích khoản quá hạn lớn nhất: An Phát, HD-001.',
    customerName: 'An Phát',
    invoiceNumber: 'HD-001',
    remainingAmount: 5000000,
    dueDate: '2026-12-01T00:00:00.000Z',
  },
  '/api/v1/copilot/attention-cards/top-risk': {
    ...ATTENTION_CARD_BASE,
    kind: 'TOP_RISK',
    status: 'empty',
    prompt: 'Rủi ro cao nhất?',
  },
};

function routeApiRequest(config: { url: string; method?: string }) {
  if (config.url.endsWith('/usage')) return Promise.resolve(USAGE);
  if (config.url === '/api/v1/copilot/settings') {
    return Promise.resolve({ defaultTone: null, defaultLanguage: null });
  }
  if (config.url === '/api/v1/copilot/pinned-prompts') {
    return Promise.resolve({ items: [] });
  }
  if (config.url in ATTENTION_CARDS) {
    return Promise.resolve(ATTENTION_CARDS[config.url]);
  }
  if (
    config.url === '/api/v1/copilot/conversations' &&
    (config.method ?? 'GET') === 'GET'
  ) {
    return Promise.resolve(CONVERSATIONS_PAGE);
  }
  if (config.url === '/api/v1/copilot/drafts') {
    return Promise.resolve(EMPTY_DRAFTS_PAGE);
  }
  if (/\/api\/v1\/copilot\/conversations\/[^/]+\/messages$/.test(config.url)) {
    return Promise.resolve({ items: [] });
  }
  if (/\/api\/v1\/copilot\/conversations\/[^/]+\/turn$/.test(config.url)) {
    return Promise.resolve(null);
  }
  return Promise.reject(
    new Error(
      `Unhandled apiRequest call: ${config.method ?? 'GET'} ${config.url}`,
    ),
  );
}

function sseResponse(events: Array<{ event: string; data: unknown }>) {
  const body = events
    .map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`)
    .join('');
  return new Response(body, { status: 200 });
}

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname}
      {location.search}
    </output>
  );
}

function renderPage({ withLocationProbe = false } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const page = () => (
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <CopilotPage />
        {withLocationProbe && <LocationProbe />}
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(page());

  return {
    ...view,
    queryClient,
    rerenderPage: () => view.rerender(page()),
  };
}

const INSIGHT_PROMPT =
  'Xem lịch sử thanh toán của khách hàng "An Phát", hóa đơn "HD-001".';
const INSIGHT_EXPLAIN_PROMPT =
  'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại.';
const INSIGHT_DATE = '2026-12-03T10:00:00Z';
const INSIGHT_CARD = {
  kind: 'OVERDUE' as const,
  title: 'Công nợ quá hạn',
  continuationPrompt: null,
  items: [
    {
      customerName: 'An Phát',
      invoiceNumber: 'HD-001',
      remainingAmount: 1000000,
      dueDate: '2026-12-01T00:00:00Z',
      overdueDays: 2,
      prompts: [
        {
          intent: 'PAYMENT_HISTORY' as const,
          label: 'Xem lịch sử thanh toán',
          prompt: INSIGHT_PROMPT,
        },
        {
          intent: 'DRAFT_REMINDER' as const,
          label: 'Soạn email nhắc',
          prompt: 'Soạn email nhắc cho An Phát.',
        },
        {
          intent: 'EXPLAIN' as const,
          label: 'Giải thích',
          prompt: INSIGHT_EXPLAIN_PROMPT,
        },
      ],
    },
  ],
};
describe('CopilotPage', () => {
  it.each(['FINANCE_MANAGER', 'SALES_REP'])(
    'loads historical cards and applies reminder permissions for %s',
    async (role) => {
      mockUseAuth.mockReturnValue({
        user: { role, subscriptionPlan: 'STARTER' },
      });
      apiRequest.mockImplementation((config) => {
        if (config.url === '/api/v1/copilot/conversations')
          return Promise.resolve({
            items: [
              {
                id: 'history-insights',
                title: 'Lịch sử công nợ',
                createdAt: INSIGHT_DATE,
                lastMessageAt: INSIGHT_DATE,
              },
            ],
            total: 1,
          });
        if (
          config.url ===
          '/api/v1/copilot/conversations/history-insights/messages'
        )
          return Promise.resolve({
            items: [
              {
                id: 'old-card',
                role: 'ASSISTANT',
                content: 'Kết quả cũ.',
                createdAt: INSIGHT_DATE,
                insightCards: [INSIGHT_CARD],
                isPartial: true,
              },
            ],
          });
        return routeApiRequest(config);
      });
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      renderPage();
      fireEvent.click(
        await screen.findByRole('button', { name: 'Mở lịch sử trò chuyện' }),
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Lịch sử công nợ' }),
      );
      const prompt = await screen.findByRole('button', {
        name: 'Xem lịch sử thanh toán',
      });
      expect(screen.getByText('Đã dừng')).toBeVisible();
      expect(!!screen.queryByRole('button', { name: 'Soạn email nhắc' })).toBe(
        role === 'FINANCE_MANAGER',
      );
      fireEvent.click(prompt);
      expect(screen.getByRole('textbox', { name: 'Nhập câu hỏi' })).toHaveValue(
        INSIGHT_PROMPT,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it('disables card prompts while a confirmation is pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          {
            event: 'done',
            data: {
              message: {
                id: 'blocked-card',
                role: 'ASSISTANT',
                content: 'Kết quả.',
                createdAt: INSIGHT_DATE,
                insightCards: [INSIGHT_CARD],
              },
              pendingAction: {
                id: 'pa1',
                actionType: 'SEND_REMINDER_EMAIL',
                status: 'PENDING',
                payload: { draftId: 'd1', receivableId: 'r1' },
                createdAt: new Date().toISOString(),
                resolvedAt: null,
                receivableLabel: 'HD-001 — An Phát',
              },
            },
          },
        ]),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);
    fireEvent.change(screen.getByLabelText('Nhập câu hỏi'), {
      target: { value: 'Công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const prompt = await screen.findByRole('button', {
      name: 'Xem lịch sử thanh toán',
    });
    await waitFor(() => expect(prompt).toBeDisabled());
    fireEvent.click(prompt);
    expect(screen.getByLabelText('Nhập câu hỏi')).toHaveValue('');
  });
  it('keeps historical card prompts disabled after a quota rejection', async () => {
    apiRequest.mockImplementation((config) => {
      if (/\/copilot\/conversations\/[^/]+\/messages$/.test(config.url))
        return Promise.resolve({
          items: [
            {
              id: 'old',
              role: 'ASSISTANT',
              content: 'Lịch sử.',
              createdAt: INSIGHT_DATE,
              insightCards: [INSIGHT_CARD],
            },
          ],
        });
      return routeApiRequest(config);
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            statusCode: 402,
            errorCode: 'PLAN_LIMIT_EXCEEDED',
            message: 'Đã đạt giới hạn gói.',
          }),
          { status: 402 },
        ),
      ),
    );
    renderPage();
    await screen.findByRole('button', { name: 'Xem lịch sử thanh toán' });
    fireEvent.change(screen.getByLabelText('Nhập câu hỏi'), {
      target: { value: 'Công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByText('Đã đạt giới hạn gói.');
    expect(
      screen.getByRole('button', { name: 'Xem lịch sử thanh toán' }),
    ).toBeDisabled();
  });
  it('appends a completed SSE card prompt to the composer without sending, then submits explicitly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        { event: 'delta', data: { text: 'Kết quả.' } },
        {
          event: 'done',
          data: {
            message: {
              id: 'm-insight',
              role: 'ASSISTANT',
              content: 'Kết quả.',
              createdAt: INSIGHT_DATE,
              insightCards: [INSIGHT_CARD],
            },
            pendingAction: null,
          },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
    fireEvent.change(composer, { target: { value: 'Xem công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const promptButton = await screen.findByRole('button', {
      name: 'Xem lịch sử thanh toán',
    });
    await waitFor(() => expect(promptButton).toBeEnabled());
    fetchMock.mockClear();
    fireEvent.change(composer, { target: { value: 'Ghi chú đang viết' } });
    fireEvent.click(promptButton);
    expect(composer).toHaveValue(`Ghi chú đang viết ${INSIGHT_PROMPT}`);
    expect(composer).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(composer, { target: { value: '' } });
    fireEvent.click(promptButton);
    expect(composer).toHaveValue(INSIGHT_PROMPT);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('sends the explain prompt immediately instead of filling the composer', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        sseResponse([
          { event: 'delta', data: { text: 'Kết quả.' } },
          {
            event: 'done',
            data: {
              message: {
                id: 'm-explain',
                role: 'ASSISTANT',
                content: 'Kết quả.',
                createdAt: INSIGHT_DATE,
                insightCards: [INSIGHT_CARD],
              },
              pendingAction: null,
            },
          },
        ]),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
    fireEvent.change(composer, { target: { value: 'Công nợ quá hạn' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const explainButton = await screen.findByRole('button', {
      name: 'Giải thích',
    });
    await waitFor(() => expect(explainButton).toBeEnabled());
    fetchMock.mockClear();
    fireEvent.change(composer, { target: { value: 'Ghi chú đang viết' } });
    fireEvent.click(explainButton);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(
      JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body).content,
    ).toBe(INSIGHT_EXPLAIN_PROMPT);
    expect(composer).toHaveValue('Ghi chú đang viết');
  });

  it('sends the chosen draft tone/language with the composer message (#544)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([
        {
          event: 'done',
          data: {
            message: {
              id: 'm-choice',
              role: 'ASSISTANT',
              content: 'Đã soạn nháp.',
              createdAt: INSIGHT_DATE,
            },
            pendingAction: null,
          },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
    fireEvent.change(composer, {
      target: { value: 'Soạn email nhắc cho An Phát' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn nháp' }));
    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Cương quyết' }));
    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Ngôn ngữ nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Tiếng Anh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(body).toMatchObject({
      content: 'Soạn email nhắc cho An Phát',
      tone: 'FIRM',
      language: 'EN',
    });
    // The user picked both, so neither is an organization default (#583).
    expect(body).not.toHaveProperty('organizationDefaultFields');
  });
  it('starts the composer from the organization defaults and sends them (#575)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/settings') {
        return Promise.resolve({ defaultTone: 'FIRM', defaultLanguage: 'EN' });
      }
      return routeApiRequest(config);
    });
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    // The defaults arrive asynchronously; the popover is where they surface.
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn nháp' }));
    await waitFor(() =>
      expect(
        screen.getByRole('combobox', { name: 'Giọng điệu nháp' }),
      ).toHaveTextContent('Cương quyết'),
    );
    expect(
      screen.getByRole('combobox', { name: 'Ngôn ngữ nháp' }),
    ).toHaveTextContent('Tiếng Anh');
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    });

    fireEvent.change(screen.getByRole('textbox', { name: 'Nhập câu hỏi' }), {
      target: { value: 'Soạn nhắc cho An Phát' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = JSON.parse(
      (fetchMock.mock.calls[0][1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(body).toMatchObject({ tone: 'FIRM', language: 'EN' });
    // Tells the server these rank below the user's own memory (#583).
    expect(body.organizationDefaultFields).toEqual(['tone', 'language']);
  });

  it('keeps a composer override for one turn only (#575)', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/settings') {
        return Promise.resolve({
          defaultTone: 'POLITE',
          defaultLanguage: null,
        });
      }
      return routeApiRequest(config);
    });
    const fetchMock = vi.fn().mockResolvedValue(sseResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
    fireEvent.change(composer, { target: { value: 'Lượt một' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tùy chọn nháp' }));
    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Cương quyết' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(
      JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body),
    ).toMatchObject({ tone: 'FIRM' });

    // The next turn starts from the organization default again.
    fireEvent.change(composer, { target: { value: 'Lượt hai' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      JSON.parse((fetchMock.mock.calls[1][1] as { body: string }).body),
    ).toMatchObject({ tone: 'POLITE' });
  });

  it('pins the typed question and offers pins in the history sidebar (#575)', async () => {
    const pinned: Array<{ id: string; content: string; createdAt: string }> =
      [];
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/pinned-prompts') {
        if (config.method === 'POST') {
          const created = {
            id: 'pin-1',
            content: (config.data as { content: string }).content,
            createdAt: INSIGHT_DATE,
          };
          pinned.push(created);
          return Promise.resolve(created);
        }
        return Promise.resolve({ items: [...pinned] });
      }
      return routeApiRequest(config);
    });
    renderPage();

    fireEvent.change(screen.getByRole('textbox', { name: 'Nhập câu hỏi' }), {
      target: { value: 'Công nợ quá hạn tháng này?' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Ghim câu hỏi đang viết' }),
    );
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/api/v1/copilot/pinned-prompts',
          method: 'POST',
          data: { content: 'Công nợ quá hạn tháng này?' },
        }),
      ),
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Nhập câu hỏi' }), {
      target: { value: '' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Mở lịch sử trò chuyện' }),
    );
    const pinnedButton = await screen.findByRole('button', {
      name: 'Công nợ quá hạn tháng này?',
    });
    fireEvent.click(pinnedButton);

    expect(screen.getByRole('textbox', { name: 'Nhập câu hỏi' })).toHaveValue(
      'Công nợ quá hạn tháng này?',
    );
  });

  it('keeps follow-ups in the selected history and introduces cards only on stream completion', async () => {
    const oldMessage = {
      id: 'old-card',
      role: 'ASSISTANT',
      content: 'Kết quả cũ.',
      createdAt: INSIGHT_DATE,
      insightCards: [INSIGHT_CARD],
    };
    let releaseHistory: () => void = () => {};
    let firstHistoryLoad = true;
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/conversations')
        return Promise.resolve({
          items: ['a', 'b'].map((id) => ({
            id: `history-${id}`,
            title: `Lịch sử ${id}`,
            createdAt: INSIGHT_DATE,
            lastMessageAt: INSIGHT_DATE,
          })),
          total: 2,
        });
      if (config.url === '/api/v1/copilot/conversations/history-a/messages') {
        if (!firstHistoryLoad) return Promise.resolve({ items: [oldMessage] });
        firstHistoryLoad = false;
        return new Promise((resolve) => {
          releaseHistory = () => resolve({ items: [oldMessage] });
        });
      }
      if (config.url === '/api/v1/copilot/conversations/history-b/messages')
        return Promise.resolve({
          items: [
            {
              id: 'legacy',
              role: 'ASSISTANT',
              content: 'Hội thoại khác.',
              createdAt: INSIGHT_DATE,
            },
          ],
        });
      return routeApiRequest(config);
    });
    let emit: (event: string, data: unknown) => void = () => {};
    let finish: () => void = () => {};
    const stream = new ReadableStream({
      start(controller) {
        emit = (event, data) =>
          controller.enqueue(
            new TextEncoder().encode(
              `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
            ),
          );
        finish = () => controller.close();
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(stream, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);
    fireEvent.click(
      screen.getByRole('button', { name: 'Mở lịch sử trò chuyện' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Lịch sử a' }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/api/v1/copilot/conversations/history-a/messages',
        }),
      ),
    );
    expect(
      screen.queryByRole('region', { name: 'Thông tin công nợ' }),
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => releaseHistory());
    const prompt = await screen.findByRole('button', {
      name: 'Xem lịch sử thanh toán',
    });
    fireEvent.click(prompt);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/history-a/messages/stream'),
        expect.any(Object),
      ),
    );
    await act(async () => emit('delta', { text: 'Đang phân tích công nợ.' }));
    expect(screen.getByText('Đang phân tích công nợ.')).toBeVisible();
    expect(
      screen.getAllByRole('region', { name: 'Thông tin công nợ' }),
    ).toHaveLength(1);
    expect(prompt).toBeDisabled();
    fireEvent.click(prompt);
    expect(screen.getByLabelText('Nhập câu hỏi')).toHaveValue('');
    await act(async () => {
      emit('done', {
        message: { ...oldMessage, id: 'new-card', content: 'Kết quả mới.' },
        pendingAction: null,
      });
      finish();
    });
    await screen.findByText('Kết quả mới.');
    expect(
      screen.getAllByRole('region', { name: 'Thông tin công nợ' }),
    ).toHaveLength(2);
    fireEvent.click(
      screen.getByRole('button', { name: 'Mở lịch sử trò chuyện' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Lịch sử b' }));
    await screen.findByText('Hội thoại khác.');
    expect(
      screen.queryByRole('region', { name: 'Thông tin công nợ' }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Mở lịch sử trò chuyện' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Lịch sử a' }));
    await screen.findByText('Kết quả cũ.');
    expect(
      screen.getAllByRole('region', { name: 'Thông tin công nợ' }),
    ).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  beforeEach(() => {
    apiRequest.mockReset();
    apiRequest.mockImplementation(routeApiRequest);
    mockUseAuth.mockReturnValue({
      user: {
        role: 'FINANCE_MANAGER',
        subscriptionPlan: 'STARTER',
        organizationId: 'org-1',
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sits on the app canvas with the shared page heading like other pages', async () => {
    renderPage();

    const heading = await screen.findByRole('heading', {
      level: 1,
      name: 'Copilot',
    });
    // An extra padded white panel doubled the shell padding and cost the
    // chat ~50px of width and ~170px of height on phones.
    const workspace = screen.getByRole('region', {
      name: 'Không gian làm việc Copilot',
    });
    expect(workspace.parentElement).not.toHaveClass('p-4');
    expect(workspace.parentElement?.parentElement).not.toHaveClass(
      'bg-background',
    );
    expect(heading).toHaveClass('text-2xl');
  });

  it('shows the welcome state when the conversation has no messages yet', async () => {
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Gửi' })).toBeDisabled();
    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    expect(composer).toHaveClass('focus-visible:ring-[3px]');
    expect(composer).not.toHaveClass('focus-visible:ring-0');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('announces the wait from a status that exists before the first send', async () => {
    let releaseFetch: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseFetch = () => resolve(sseResponse([]));
          }),
      ),
    );
    renderPage();

    // The transcript only mounts once a question exists, so a status living
    // there would arrive with its text already inside and be missed.
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('');

    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Tóm tắt công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(status).toHaveTextContent('Copilot đang trả lời…'),
    );
    // Inside the busy log it would be deferred until the first delta.
    expect(
      screen.getByRole('log', { name: 'Cuộc trò chuyện Copilot' }),
    ).not.toContainElement(status);

    releaseFetch();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Dừng' }),
      ).not.toBeInTheDocument(),
    );
    expect(status).toHaveTextContent('');
  });

  it('stops announcing the wait as soon as the reply fails', async () => {
    // The reader stays open after the error event, exactly like a server that
    // ends the turn without closing the socket.
    let failTurn: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              start(controller) {
                failTurn = () => {
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: error\ndata: ${JSON.stringify({
                        errorCode: 'INTERNAL_SERVER_ERROR',
                        message: 'Copilot tạm thời không phản hồi.',
                      })}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('');

    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Tóm tắt công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(status).toHaveTextContent('Copilot đang trả lời…'),
    );

    failTurn();
    // The turn failed, so the wait must not be announced again while the
    // reader is still open.
    await waitFor(() => expect(status).toHaveTextContent(''));
    expect(screen.getByRole('button', { name: 'Dừng' })).toBeInTheDocument();
  });

  it('shows the Copilot layout behind an upgrade gate for the FREE plan', async () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
    });
    renderPage({ withLocationProbe: true });

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );

    await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
    expect(
      screen.getByRole('heading', { name: /copilot đang bị khóa/i }),
    ).toBeInTheDocument();
    const copilotContent = document.querySelector('[inert]');
    expect(copilotContent).not.toBeNull();
    expect(copilotContent).toHaveAttribute('inert');
    expect(copilotContent).toHaveAttribute('aria-hidden', 'true');

    fireEvent.click(screen.getByRole('button', { name: /nâng cấp gói/i }));

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/settings?tab=billing',
    );
  });

  it('groups the history and drafts actions in a labelled toolbar', async () => {
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByRole('toolbar', { name: /lịch sử và bản nháp/i }),
      ).toBeInTheDocument(),
    );
  });

  it('keeps Tab inside the upgrade gate', async () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
    });
    renderPage();

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveFocus());

    fireEvent.keyDown(dialog, { key: 'Tab' });
    const upgrade = screen.getByRole('button', { name: /nâng cấp gói/i });
    expect(upgrade).toHaveFocus();

    // The gate is aria-modal: tabbing past its last control wraps back
    // instead of escaping to the app chrome behind it.
    expect(fireEvent.keyDown(dialog, { key: 'Tab' })).toBe(false);
    expect(upgrade).toHaveFocus();
  });

  it('asks users without subscription permission to contact an administrator', async () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'VIEWER', subscriptionPlan: 'FREE' },
    });
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );

    expect(
      screen.getByText(/liên hệ quản trị viên để nâng cấp gói/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /nâng cấp gói/i }),
    ).not.toBeInTheDocument();
  });

  it('closes an open Copilot sheet when the plan loses access', async () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'STARTER' },
    });
    const { rerenderPage } = renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Lịch sử trò chuyện' }),
    ).toBeInTheDocument();

    mockUseAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
    });
    rerenderPage();

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Lịch sử trò chuyện' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('streams an answer, shows a pending action card, and confirms it', async () => {
    let usageRequests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          { event: 'delta', data: { text: 'Mình có thể gửi email nhắc.' } },
          {
            event: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Mình có thể gửi email nhắc.',
                createdAt: '2026-08-09T00:00:00Z',
              },
              pendingAction: {
                id: 'pa1',
                actionType: 'SEND_REMINDER_EMAIL',
                status: 'PENDING',
                payload: { draftId: 'd1', receivableId: 'r1' },
                // Fresh: an old createdAt is expired by the 10-minute TTL.
                createdAt: new Date().toISOString(),
                resolvedAt: null,
              },
            },
          },
        ]),
      ),
    );
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/actions/pa1/confirm') {
        return Promise.resolve({ reminderExecutionId: 'ex1' });
      }
      if (config.url === '/api/v1/copilot/usage') {
        return Promise.resolve({ ...USAGE, turnsUsed: usageRequests++ });
      }
      return routeApiRequest(config);
    });
    const { queryClient } = renderPage();
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Send reminder email for r1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(
        screen.getByText(/xác nhận gửi email nhắc thanh toán/i),
      ).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ['copilot-usage'],
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByText(/đã dùng 1\/50 lượt copilot/i),
      ).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /xác nhận gửi/i }));
    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({ url: '/api/v1/copilot/actions/pa1/confirm' }),
      ),
    );
  });

  it('shows an in-chat notice instead of the card for an expired proposal from history', async () => {
    apiRequest.mockImplementation((config) => {
      if (
        /\/api\/v1\/copilot\/conversations\/[^/]+\/messages$/.test(config.url)
      ) {
        return Promise.resolve({
          items: [
            {
              id: 'old-expired',
              role: 'ASSISTANT',
              content: 'Đề xuất cũ.',
              createdAt: INSIGHT_DATE,
            },
          ],
          pendingAction: {
            id: 'pa-expired',
            actionType: 'SEND_REMINDER_EMAIL',
            status: 'EXPIRED',
            payload: { draftId: 'd1', receivableId: 'r1' },
            receivableLabel: 'HD-001 — An Phát',
            createdAt: INSIGHT_DATE,
            resolvedAt: INSIGHT_DATE,
          },
          pendingActions: [],
        });
      }
      return routeApiRequest(config);
    });
    renderPage();
    await screen.findByText('Đề xuất cũ.');

    expect(
      await screen.findByText(
        'Email chờ đã hết hạn. Hãy yêu cầu Copilot soạn lại.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/xác nhận gửi email nhắc thanh toán/i),
    ).not.toBeInTheDocument();
  });

  it('shows a Stop button while streaming, which aborts the request', async () => {
    let releaseFetch: () => void = () => {};
    let requestSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation((_url: string, init: { signal: AbortSignal }) => {
          requestSignal = init.signal;
          return new Promise((resolve) => {
            releaseFetch = () => resolve(sseResponse([]));
          });
        }),
    );
    renderPage();
    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );

    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Câu hỏi dài' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /dừng/i })).toBeInTheDocument(),
    );
    expect(screen.getByText('Copilot đang trả lời…')).toBeInTheDocument();
    expect(
      screen.getByRole('log', { name: 'Cuộc trò chuyện Copilot' }),
    ).toHaveAttribute('aria-busy', 'true');
    expect(requestSignal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /dừng/i }));
    expect(requestSignal?.aborted).toBe(true);
    releaseFetch();

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /dừng/i }),
      ).not.toBeInTheDocument(),
    );
  });

  it('keeps the chat full-width and loads drafts only when their drawer opens', async () => {
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/drafts') {
        return Promise.resolve({
          items: [
            {
              id: 'draft-1',
              receivableId: 'rec-1',
              recipientEmail: 'ap@abc.vn',
              subject: 'Nhắc thanh toán ABC Company',
              bodyHtml: '<p>...</p>',
              status: 'CANCELLED',
              pendingActionId: null,
              createdAt: '2026-08-14T08:00:00Z',
            },
          ],
          total: 1,
        });
      }
      return routeApiRequest(config);
    });

    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByText(/nhắc thanh toán abc company/i),
    ).not.toBeInTheDocument();
    expect(apiRequest).not.toHaveBeenCalledWith(
      expect.objectContaining({ url: '/api/v1/copilot/drafts' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /mở bản nháp email/i }));
    await waitFor(() =>
      expect(
        screen.getByText(/nhắc thanh toán abc company/i),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole('dialog', { name: 'Bản nháp email' }),
    ).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/api/v1/copilot/drafts' }),
    );
  });

  it('opens chat history as a named drawer and closes it from its header', async () => {
    renderPage();

    fireEvent.click(
      screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
    );

    let drawer = await screen.findByRole('dialog', {
      name: 'Lịch sử trò chuyện',
    });
    expect(drawer).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });
    await waitFor(() => expect(drawer).not.toBeInTheDocument());

    fireEvent.click(
      screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
    );
    drawer = await screen.findByRole('dialog', { name: 'Lịch sử trò chuyện' });
    fireEvent.click(
      screen.getByRole('button', { name: /đóng lịch sử trò chuyện/i }),
    );
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
  });

  it('shows a hover label for the history drawer button', async () => {
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    await expect(
      hoverTooltip(
        screen.getByRole('button', { name: 'Mở lịch sử trò chuyện' }),
      ),
    ).resolves.toBe('Mở lịch sử trò chuyện');
  });

  it('shows a hover label for the drafts drawer button', async () => {
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    await expect(
      hoverTooltip(screen.getByRole('button', { name: 'Mở bản nháp email' })),
    ).resolves.toBe('Mở bản nháp email');
  });

  it('locks the input after hitting the Copilot plan quota', async () => {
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
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Tóm tắt công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(screen.getByText(/đã đạt giới hạn gói free/i)).toBeInTheDocument(),
    );
    expect(screen.getByLabelText(/nhập câu hỏi/i)).toBeDisabled();
  });

  it('allows the chat column to shrink inside the Copilot flex layout', async () => {
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );

    expect(
      document.querySelector('.min-w-0.flex-1.flex-col'),
    ).toBeInTheDocument();
  });

  it('keeps the workspace sized to the app canvas after a reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          {
            event: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Đây là câu trả lời.',
                createdAt: '2026-08-09T00:00:00Z',
              },
            },
          },
        ]),
      ),
    );
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText(/bạn muốn xử lý công nợ nào/i),
      ).toBeInTheDocument(),
    );
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Tóm tắt công nợ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(screen.getByText('Đây là câu trả lời.')).toBeInTheDocument(),
    );

    const workspace = screen.getByRole('region', {
      name: /không gian làm việc copilot/i,
    });
    expect(workspace.parentElement).toHaveClass('h-full');
  });

  it('keeps the Copilot panels inside one shared workspace shell', async () => {
    renderPage();

    const workspace = await screen.findByRole('region', {
      name: /không gian làm việc copilot/i,
    });

    expect(workspace).toHaveClass('overflow-hidden', 'rounded-2xl');
    expect(workspace).not.toHaveClass('shadow-lg', 'bg-card/70');
  });

  it('names the composer buttons by their visible Vietnamese text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise(() => {})),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    expect(screen.getByRole('button', { name: 'Gửi' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Câu hỏi dài' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    const stop = await screen.findByRole('button', { name: 'Dừng' });
    expect(stop).not.toHaveAttribute('aria-label');
    expect(
      screen.queryByRole('button', { name: 'Send' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the composer input flexible and the form safe on mobile', async () => {
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
    expect(composer).toHaveClass('min-w-0', 'flex-1');
    expect(composer.closest('form')).toHaveAttribute(
      'data-testid',
      'copilot-composer',
    );
    expect(composer.closest('form')).toHaveClass(
      'pb-[calc(0.625rem+env(safe-area-inset-bottom))]',
    );
  });

  it('hides the stop icon from assistive technology', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise(() => {})),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Câu hỏi dài' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    const stop = await screen.findByRole('button', { name: 'Dừng' });
    expect(stop.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('restores the question into an empty composer when sending fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(composer).toHaveValue('Tóm tắt công nợ'));
  });

  it('shows the failed question once, in the composer and not in the chat', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() => expect(composer).toHaveValue('Tóm tắt công nợ'));
    // The optimistic bubble goes with the failed request; restoring the draft
    // must not leave the same question rendered twice.
    expect(screen.queryByText('Tóm tắt công nợ', { selector: 'p' })).toBeNull();
  });

  it('keeps a question the server already saved out of the composer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    );
    // The connection dropped before the response headers, but the backend had
    // already persisted the question: the history proves it.
    let messageLoads = 0;
    apiRequest.mockImplementation((config) => {
      if (/\/copilot\/conversations\/[^/]+\/messages$/.test(config.url)) {
        messageLoads += 1;
        if (messageLoads === 1) return Promise.resolve({ items: [] });
        return Promise.resolve({
          items: [
            {
              id: 'u1',
              role: 'USER',
              content: 'Tóm tắt công nợ',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        });
      }
      return routeApiRequest(config);
    });
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    // Restoring it would offer a resend that duplicates the saved question and
    // bills another turn.
    await screen.findByText('Tóm tắt công nợ', { selector: 'p' });
    expect(composer).toHaveValue('');
  });

  it('does not restore a failed question into the conversation the user switched to', async () => {
    let rejectFetch: (reason: unknown) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            rejectFetch = reject;
          }),
      ),
    );
    apiRequest.mockImplementation((config) => {
      if (config.url === '/api/v1/copilot/conversations') {
        return Promise.resolve({
          items: [
            {
              id: 'c1',
              title: 'Cuộc trò chuyện cũ',
              createdAt: '2026-08-09T00:00:00Z',
              lastMessageAt: '2026-08-09T00:00:00Z',
            },
          ],
          total: 1,
        });
      }
      if (/\/copilot\/conversations\/c1\/messages$/.test(config.url)) {
        return Promise.resolve({ items: [] });
      }
      return routeApiRequest(config);
    });
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Câu hỏi của cuộc cũ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByRole('button', { name: 'Dừng' });

    fireEvent.click(
      screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Cuộc trò chuyện cũ' }),
    );

    await act(async () => {
      rejectFetch(new TypeError('Failed to fetch'));
    });

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Dừng' }),
      ).not.toBeInTheDocument(),
    );
    // The old question belongs to the conversation it was typed in.
    expect(screen.getByLabelText(/nhập câu hỏi/i)).toHaveValue('');
  });

  it('fills the composer from an attention card without calling the model (#546)', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const card = await screen.findByRole('button', {
      name: /quá hạn lớn nhất/i,
    });
    // Opening the page fetched only the deterministic cards endpoint.
    expect(apiRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/api/v1/copilot/attention-cards/largest-overdue',
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(card);

    expect(screen.getByLabelText(/nhập câu hỏi/i)).toHaveValue(
      'Phân tích khoản quá hạn lớn nhất: An Phát, HD-001.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hands the question back when Stop lands before the POST is dispatched', async () => {
    // The token lookup still runs before the POST: stopping during it must
    // leave the question unsent and put it back in the composer.
    // A real fetch rejects an already-aborted request before it leaves the
    // browser; this mock mirrors that so "posted" means "hit the network".
    let posted = false;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation((_url: string, init: { signal: AbortSignal }) => {
          if (init.signal.aborted) {
            return Promise.reject(new DOMException('aborted', 'AbortError'));
          }
          posted = true;
          return Promise.reject(new TypeError('Failed to fetch'));
        }),
    );
    let releaseToken: (token: string) => void = () => {};
    vi.mocked(authTokenManager.getValidAccessToken).mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseToken = resolve;
        }),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Dừng' }));
    releaseToken('token-1');

    await waitFor(() => expect(composer).toHaveValue('Tóm tắt công nợ'));
    // The request never reached the server, so the turn was not counted.
    expect(posted).toBe(false);
    expect(
      screen.queryByText('Tóm tắt công nợ', { selector: 'p' }),
    ).not.toBeInTheDocument();
  });

  it('hands the question back when Stop lands after the POST but before its headers', async () => {
    // Real fetch rejects with AbortError when the signal fires; the never-
    // settling promise has to honour the signal or send() would never finish.
    let dispatched = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        (_url: string, init: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            dispatched = true;
            init.signal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Dừng' }));
    expect(dispatched).toBe(true);

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Dừng' }),
      ).not.toBeInTheDocument(),
    );
    // The history does not hold the question, so the server never took the
    // turn: it comes back for a retry and the bubble is gone.
    await waitFor(() => expect(composer).toHaveValue('Tóm tắt công nợ'));
    expect(screen.queryByText('Tóm tắt công nợ')).not.toBeInTheDocument();
  });

  it('keeps the composer empty and the streamed answer when the stream breaks after acceptance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  `event: delta\ndata: ${JSON.stringify({ text: 'Đang phân tích' })}\n\n`,
                ),
              );
            },
            // Pull-based so the delta is delivered before the socket dies.
            pull(controller) {
              controller.error(new TypeError('stream cut'));
            },
          }),
          { status: 200 },
        ),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    // The backend already counted this turn, so the question must not be
    // handed back for a duplicate send; the streamed text stays on screen.
    await screen.findByText('Đang phân tích');
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Dừng' }),
      ).not.toBeInTheDocument(),
    );
    // The streamed text survives the broken tail and nothing comes back.
    expect(screen.getByText('Đang phân tích')).toBeInTheDocument();
    expect(composer).toHaveValue('');
  });

  it('does not overwrite text typed while the failed send was in flight', async () => {
    let rejectFetch: (reason: unknown) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            rejectFetch = reject;
          }),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await screen.findByRole('button', { name: 'Dừng' });
    fireEvent.change(composer, { target: { value: 'Câu hỏi mới' } });
    rejectFetch(new TypeError('Failed to fetch'));

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Dừng' }),
      ).not.toBeInTheDocument(),
    );
    expect(composer).toHaveValue('Câu hỏi mới');
  });

  it('keeps the composer empty when the server accepted the question', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          {
            event: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Đây là câu trả lời.',
                createdAt: '2026-08-09T00:00:00Z',
              },
            },
          },
        ]),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await screen.findByText('Đây là câu trả lời.');
    expect(composer).toHaveValue('');
  });

  it('keeps the composer usable while a reply is streaming', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => new Promise(() => {})),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Câu hỏi dài' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await screen.findByRole('button', { name: 'Dừng' });
    expect(composer).not.toBeDisabled();
  });

  it('returns focus to the composer after a turn finishes', async () => {
    let releaseFetch: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseFetch = () =>
              resolve(
                sseResponse([
                  {
                    event: 'done',
                    data: {
                      message: {
                        id: 'm1',
                        role: 'ASSISTANT',
                        content: 'Đây là câu trả lời.',
                        createdAt: '2026-08-09T00:00:00Z',
                      },
                      pendingAction: null,
                    },
                  },
                ]),
              );
          }),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    // The reader parked focus on the Stop button; when it unmounts the
    // browser drops focus to <body>, which is when focus must come back.
    const stopButton = await screen.findByRole('button', { name: 'Dừng' });
    stopButton.focus();
    expect(stopButton).toHaveFocus();
    releaseFetch();

    await screen.findByText('Đây là câu trả lời.');
    await waitFor(() => expect(composer).toHaveFocus());
  });

  it('does not pull focus back to the composer on a coarse pointer', async () => {
    let releaseFetch: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseFetch = () =>
              resolve(
                sseResponse([
                  {
                    event: 'done',
                    data: {
                      message: {
                        id: 'm1',
                        role: 'ASSISTANT',
                        content: 'Đây là câu trả lời.',
                        createdAt: '2026-08-09T00:00:00Z',
                      },
                      pendingAction: null,
                    },
                  },
                ]),
              );
          }),
      ),
    );
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
      })),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    fireEvent.change(composer, { target: { value: 'Tóm tắt công nợ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    // Same turn as the fine-pointer case; only the pointer type differs.
    const stopButton = await screen.findByRole('button', { name: 'Dừng' });
    stopButton.focus();
    expect(stopButton).toHaveFocus();
    releaseFetch();

    await screen.findByText('Đây là câu trả lời.');
    // A touch keyboard would pop up if focus jumped back on a phone.
    expect(composer).not.toHaveFocus();
  });

  it('shows the pending-action placeholder while a proposal needs an answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          {
            event: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Mình có thể gửi email nhắc.',
                createdAt: new Date().toISOString(),
              },
              pendingAction: {
                id: 'pa1',
                actionType: 'SEND_REMINDER_EMAIL',
                status: 'PENDING',
                payload: { draftId: 'd1', receivableId: 'r1' },
                receivableLabel: null,
                createdAt: new Date().toISOString(),
                resolvedAt: null,
              },
            },
          },
        ]),
      ),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);

    const composer = screen.getByLabelText(/nhập câu hỏi/i);
    expect(composer).toHaveAttribute('placeholder', 'Hỏi về công nợ…');

    fireEvent.change(composer, { target: { value: 'Soạn email nhắc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(composer).toHaveAttribute(
        'placeholder',
        'Xác nhận hoặc hủy email đang chờ để tiếp tục…',
      ),
    );
    expect(composer).toBeDisabled();
  });

  describe('auto-scroll', () => {
    const geometry = { distanceFromBottom: 0 };
    // jsdom's own property descriptors are what the rest of the suite expects
    // back, so restore them rather than deleting the stubs.
    let savedDescriptors = new Map<string, PropertyDescriptor | undefined>();

    function ownDescriptor(key: string) {
      let target: object | null = Element.prototype;
      while (target) {
        const descriptor = Object.getOwnPropertyDescriptor(target, key);
        if (descriptor) return descriptor;
        target = Object.getPrototypeOf(target) as object | null;
      }
      return undefined;
    }

    function stubScrollGeometry({
      distanceFromBottom,
    }: {
      distanceFromBottom: number;
    }) {
      const scrollTo = vi.fn();
      geometry.distanceFromBottom = distanceFromBottom;
      for (const key of [
        'scrollHeight',
        'clientHeight',
        'scrollTop',
        'scrollTo',
      ]) {
        savedDescriptors.set(key, ownDescriptor(key));
      }
      Object.defineProperty(Element.prototype, 'scrollHeight', {
        configurable: true,
        get: () => 1000,
      });
      Object.defineProperty(Element.prototype, 'clientHeight', {
        configurable: true,
        get: () => 400,
      });
      Object.defineProperty(Element.prototype, 'scrollTop', {
        configurable: true,
        get() {
          return 600 - geometry.distanceFromBottom;
        },
        set: () => {},
      });
      Object.defineProperty(Element.prototype, 'scrollTo', {
        configurable: true,
        writable: true,
        value: scrollTo,
      });
      return scrollTo;
    }

    afterEach(() => {
      Reflect.deleteProperty(window, 'onscrollend');
      for (const [key, descriptor] of savedDescriptors) {
        if (descriptor) {
          Object.defineProperty(Element.prototype, key, descriptor);
        } else {
          Reflect.deleteProperty(Element.prototype, key);
        }
      }
      savedDescriptors = new Map();
    });

    it('scrolls to the bottom when a new message arrives while near the bottom', async () => {
      let releaseFetch: () => void = () => {};
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              releaseFetch = () =>
                resolve(
                  sseResponse([
                    {
                      event: 'delta',
                      data: { text: 'Đang soạn câu trả lời.' },
                    },
                    {
                      event: 'done',
                      data: {
                        message: {
                          id: 'm1',
                          role: 'ASSISTANT',
                          content: 'Đang soạn câu trả lời.',
                          createdAt: '2026-08-09T00:00:00Z',
                        },
                        pendingAction: null,
                      },
                    },
                  ]),
                );
            }),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });
      // Send scrolls once; only the new message's own scroll is under test.
      scrollTo.mockClear();
      releaseFetch();

      await screen.findByText('Đang soạn câu trả lời.');
      expect(scrollTo).toHaveBeenCalled();
    });

    it('scrolls while streaming text keeps growing', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 0 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

      await screen.findByRole('button', { name: 'Dừng' });
      const callsBefore = scrollTo.mock.calls.length;
      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });
      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'nữa.' } });
      });

      expect(scrollTo.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    it('scrolls instantly when the user prefers reduced motion', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      vi.stubGlobal(
        'matchMedia',
        vi.fn().mockImplementation((query: string) => ({
          matches: true,
          media: query,
        })),
      );
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let releaseFetch: () => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(
          () =>
            new Promise((resolve) => {
              releaseFetch = () =>
                resolve(
                  sseResponse([
                    {
                      event: 'done',
                      data: {
                        message: {
                          id: 'm1',
                          role: 'ASSISTANT',
                          content: 'Đang soạn câu trả lời.',
                          createdAt: '2026-08-09T00:00:00Z',
                        },
                        pendingAction: null,
                      },
                    },
                  ]),
                );
            }),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });
      // Clear the mount and send scrolls so only the reply's is asserted.
      scrollTo.mockClear();
      releaseFetch();

      await screen.findByText('Đang soạn câu trả lời.');
      expect(scrollTo).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: 'auto' }),
      );
    });

    it('follows a question the user sends even after scrolling up', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');
      geometry.distanceFromBottom = 400;
      fireEvent.scroll(region);
      scrollTo.mockClear();

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(() => new Promise(() => {})),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      // Sending is an explicit intent to see the answer, unlike an incoming token.
      expect(scrollTo).toHaveBeenCalled();
      const lastCall = scrollTo.mock.calls.at(-1)?.[0] as
        | ScrollToOptions
        | undefined;
      expect(lastCall?.top).toBe(1000);
    });

    it('opens a switched-to conversation at the bottom again', async () => {
      apiRequest.mockImplementation((config) => {
        if (config.url === '/api/v1/copilot/conversations') {
          return Promise.resolve({
            items: [
              {
                id: 'c1',
                title: 'Cuộc trò chuyện cũ',
                createdAt: '2026-08-09T00:00:00Z',
                lastMessageAt: '2026-08-09T00:00:00Z',
              },
            ],
            total: 1,
          });
        }
        if (/\/copilot\/conversations\/c1\/messages$/.test(config.url)) {
          return Promise.resolve({
            items: [
              {
                id: 'h1',
                role: 'USER',
                content: 'Câu hỏi cũ',
                createdAt: '2026-08-09T00:00:00Z',
              },
            ],
          });
        }
        return routeApiRequest(config);
      });
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');
      geometry.distanceFromBottom = 400;
      fireEvent.scroll(region);
      // Only the switched-to conversation's own scroll is under test.
      scrollTo.mockClear();

      fireEvent.click(
        screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Cuộc trò chuyện cũ' }),
      );

      await screen.findByText('Câu hỏi cũ');
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      const lastCall = scrollTo.mock.calls.at(-1)?.[0] as
        | ScrollToOptions
        | undefined;
      expect(lastCall?.top).toBe(1000);
    });

    it('does not scroll on a streaming delta while the user is far from the bottom', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');
      geometry.distanceFromBottom = 400;
      fireEvent.scroll(region);
      scrollTo.mockClear();

      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });
      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'nữa.' } });
      });

      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('opens a loaded history instantly so the animation cannot flip the stick flag', async () => {
      apiRequest.mockImplementation((config) => {
        if (config.url === '/api/v1/copilot/conversations') {
          return Promise.resolve({
            items: [
              {
                id: 'c1',
                title: 'Cuộc trò chuyện cũ',
                createdAt: '2026-08-09T00:00:00Z',
                lastMessageAt: '2026-08-09T00:00:00Z',
              },
            ],
            total: 1,
          });
        }
        if (/\/copilot\/conversations\/c1\/messages$/.test(config.url)) {
          return Promise.resolve({
            items: [
              {
                id: 'h1',
                role: 'USER',
                content: 'Câu hỏi cũ',
                createdAt: '2026-08-09T00:00:00Z',
              },
              {
                id: 'h2',
                role: 'ASSISTANT',
                content: 'Câu trả lời cũ',
                createdAt: '2026-08-09T00:00:01Z',
              },
            ],
          });
        }
        return routeApiRequest(config);
      });
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      fireEvent.click(
        screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Cuộc trò chuyện cũ' }),
      );

      await screen.findByText('Câu trả lời cũ');
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      // A bulk history jump must not animate: its own scroll events would
      // otherwise arrive mid-animation and clear the stick flag.
      expect(scrollTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ behavior: 'auto' }),
      );
    });

    // The first list after a conversation opens lands instantly, so only a
    // message added to a loaded history scrolls smoothly.
    function mockLoadedHistory() {
      apiRequest.mockImplementation((config) => {
        if (config.url === '/api/v1/copilot/conversations') {
          return Promise.resolve({
            items: [
              {
                id: 'c1',
                title: 'Cuộc trò chuyện cũ',
                createdAt: '2026-08-09T00:00:00Z',
                lastMessageAt: '2026-08-09T00:00:00Z',
              },
            ],
            total: 1,
          });
        }
        if (/\/copilot\/conversations\/c1\/messages$/.test(config.url)) {
          return Promise.resolve({
            items: [
              {
                id: 'h1',
                role: 'USER',
                content: 'Câu hỏi cũ',
                createdAt: '2026-08-09T00:00:00Z',
              },
              {
                id: 'h2',
                role: 'ASSISTANT',
                content: 'Câu trả lời cũ',
                createdAt: '2026-08-09T00:00:01Z',
              },
            ],
          });
        }
        return routeApiRequest(config);
      });
    }

    async function openLoadedHistory() {
      fireEvent.click(
        screen.getByRole('button', { name: /mở lịch sử trò chuyện/i }),
      );
      fireEvent.click(
        await screen.findByRole('button', { name: 'Cuộc trò chuyện cũ' }),
      );
      await screen.findByText('Câu trả lời cũ');
    }

    it('re-reads the real distance when the programmatic scroll settles', async () => {
      mockLoadedHistory();
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      await openLoadedHistory();

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      // The question bubble animates smoothly now that history is loaded.
      await waitFor(() =>
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: 'smooth' }),
        ),
      );

      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');
      // The animation passes through a position below the bottom; its own
      // scroll event looks like the page's, so it is ignored.
      geometry.distanceFromBottom = -300;
      fireEvent.scroll(region);
      // It settles 300px short of the bottom: the reader is reading history.
      geometry.distanceFromBottom = 300;
      fireEvent(region, new Event('scrollend'));
      scrollTo.mockClear();

      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });

      // Settled away from the bottom: this reader must not be yanked down.
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('stops swallowing scrolls when the browser has no scrollend', async () => {
      // jsdom ships onscrollend; delete it to model an older browser.
      Reflect.deleteProperty(window, 'onscrollend');
      mockLoadedHistory();
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      await openLoadedHistory();

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      // The question bubble animates smoothly now that history is loaded.
      await waitFor(() =>
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: 'smooth' }),
        ),
      );

      // The browser drops scrollend (or never moved the list) and the reader
      // ends up far from the bottom without any event telling us.
      geometry.distanceFromBottom = 300;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
      });
      scrollTo.mockClear();

      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });

      // The fallback re-read the position, so this reader is left alone.
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('leaves a supported scrollend to settle the scroll, not a fixed timer', async () => {
      // A real smooth scroll can run longer than any fixed timeout. Chrome
      // fires scrollend, so the timer must not cut the animation short.
      Object.defineProperty(window, 'onscrollend', {
        configurable: true,
        value: null,
      });
      try {
        mockLoadedHistory();
        const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
        renderPage();
        await screen.findByText(/bạn muốn xử lý công nợ nào/i);

        await openLoadedHistory();

        let pushEvent: (event: unknown) => void = () => {};
        vi.stubGlobal(
          'fetch',
          vi.fn().mockResolvedValue(
            new Response(
              new ReadableStream({
                start(controller) {
                  pushEvent = (event) => {
                    const typed = event as { event: string; data: unknown };
                    controller.enqueue(
                      new TextEncoder().encode(
                        `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                      ),
                    );
                  };
                },
              }),
              { status: 200 },
            ),
          ),
        );
        fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
          target: { value: 'Tóm tắt công nợ' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
        await screen.findByRole('button', { name: 'Dừng' });

        // The question bubble animates smoothly now that history is loaded.
        await waitFor(() =>
          expect(scrollTo).toHaveBeenCalledWith(
            expect.objectContaining({ behavior: 'smooth' }),
          ),
        );

        // The animation is still running past any fixed timeout.
        geometry.distanceFromBottom = 300;
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 250));
        });
        scrollTo.mockClear();

        await act(async () => {
          pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
        });

        // Still latched: the reader who was at the bottom keeps following.
        expect(scrollTo).toHaveBeenCalled();
      } finally {
        Reflect.deleteProperty(window, 'onscrollend');
      }
    });

    it('opens a single-message history instantly too', async () => {
      apiRequest.mockImplementation((config) => {
        if (config.url === '/api/v1/copilot/conversations') {
          return Promise.resolve({
            items: [
              {
                id: 'c1',
                title: 'Cuộc trò chuyện cũ',
                createdAt: '2026-08-09T00:00:00Z',
                lastMessageAt: '2026-08-09T00:00:00Z',
              },
            ],
            total: 1,
          });
        }
        if (/\/copilot\/conversations\/c1\/messages$/.test(config.url)) {
          return Promise.resolve({
            items: [
              {
                id: 'h1',
                role: 'ASSISTANT',
                content: 'Câu trả lời cũ',
                createdAt: '2026-08-09T00:00:00Z',
              },
            ],
          });
        }
        return routeApiRequest(config);
      });
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      await openLoadedHistory();
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      // One row is still a history jump, not a message arriving mid-chat.
      expect(scrollTo).toHaveBeenLastCalledWith(
        expect.objectContaining({ behavior: 'auto' }),
      );
    });

    it('ignores the scroll events its own scrollTo fires, then honours a real one', async () => {
      mockLoadedHistory();
      // Start far from the bottom so the send's smooth scroll has room to run.
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 600 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      await openLoadedHistory();

      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');
      // The initial render and history load scrolled the list programmatically.
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());
      scrollTo.mockClear();

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      // Send first: its own smooth scroll must already be under way before the
      // animation's scroll events are simulated, or the spy would conflate them.
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });
      // The question bubble animates smoothly now that history is loaded,
      // which opens the window in which the page's own scroll events must not
      // be read as the reader's.
      await waitFor(() =>
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: 'smooth' }),
        ),
      );
      scrollTo.mockClear();

      // A smooth animation reports positions far from the bottom on its way
      // down; those events are the page's own, not the reader scrolling up.
      geometry.distanceFromBottom = 300;
      fireEvent.scroll(region);
      // The animation then lands on the newest message.
      geometry.distanceFromBottom = 0;
      fireEvent(region, new Event('scrollend'));
      scrollTo.mockClear();

      // Still stuck to the bottom, so a delta scrolls into view.
      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });
      expect(scrollTo).toHaveBeenCalled();
      // The optimistic message's smooth scroll is over.
      fireEvent(region, new Event('scrollend'));

      // Now a genuine scroll up: the flag must flip again.
      geometry.distanceFromBottom = 400;
      fireEvent.scroll(region);
      scrollTo.mockClear();

      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'nữa.' } });
      });
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('stops following when the reader reverses direction inside a smooth scroll', async () => {
      mockLoadedHistory();
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 600 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      await openLoadedHistory();

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}
data: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      const region = document.querySelector('[data-testid="copilot-scroll"]');
      if (!(region instanceof HTMLElement)) throw new Error('missing region');

      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      // The question bubble animates smoothly now that history is loaded:
      // it starts at scrollTop 0 and travels down to 300.
      await waitFor(() =>
        expect(scrollTo).toHaveBeenCalledWith(
          expect.objectContaining({ behavior: 'smooth' }),
        ),
      );

      // The animation reaches scrollTop 300: still downward, still ignored.
      geometry.distanceFromBottom = 300;
      fireEvent.scroll(region);

      // The reader then pulls back up mid-animation, from 300 to 150. Measured
      // against the position the animation started from that is still
      // "downward" and would be swallowed; it is a reversal, so stop following.
      geometry.distanceFromBottom = 450;
      fireEvent.scroll(region);
      scrollTo.mockClear();
      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });

      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('preserves bottom-following when buffered deltas grow the DOM after a render', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 10 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });
      scrollTo.mockClear();

      // Several buffered deltas add enough content in one render that post-
      // render geometry appears far from the bottom. That distance is content
      // growth, not reader movement; bottom-following must survive.
      geometry.distanceFromBottom = 400;
      await act(async () => {
        pushEvent({
          event: 'delta',
          data: { text: 'Một đoạn trả lời dài hơn 80px trong một render.' },
        });
      });

      expect(scrollTo).toHaveBeenCalled();
    });

    it('scrolls streaming deltas instantly so the smooth animation cannot flip the stick flag', async () => {
      const scrollTo = stubScrollGeometry({ distanceFromBottom: 0 });
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let pushEvent: (event: unknown) => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
              },
            }),
            { status: 200 },
          ),
        ),
      );
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Tóm tắt công nợ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });
      scrollTo.mockClear();

      await act(async () => {
        pushEvent({ event: 'delta', data: { text: 'Một đoạn ' } });
      });

      expect(scrollTo).toHaveBeenCalledWith(
        expect.objectContaining({ behavior: 'auto' }),
      );
    });
  });

  describe('turn failure alert line (#554)', () => {
    it('shows the alert line on failure and disappears on the next send', async () => {
      renderPage();
      await screen.findByText(/bạn muốn xử lý công nợ nào/i);

      let pushEvent: (event: unknown) => void = () => {};
      let closeStream: () => void = () => {};
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            new ReadableStream({
              start(controller) {
                pushEvent = (event) => {
                  const typed = event as { event: string; data: unknown };
                  controller.enqueue(
                    new TextEncoder().encode(
                      `event: ${typed.event}\ndata: ${JSON.stringify(typed.data)}\n\n`,
                    ),
                  );
                };
                closeStream = () => controller.close();
              },
            }),
            { status: 200 },
          ),
        ),
      );

      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Câu hỏi đầu tiên' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      await screen.findByRole('button', { name: 'Dừng' });

      // Fire an error event and close the stream
      await act(async () => {
        pushEvent({
          event: 'error',
          data: { errorCode: 'SOME_ERROR', message: 'Lỗi từ server' },
        });
        closeStream();
      });

      // The alert line should be visible
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent('Lỗi từ server');
      });

      // Send another question: the alert should disappear
      fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
        target: { value: 'Câu hỏi thứ hai' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

      await waitFor(() => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
    });
  });
});

describe('CopilotPage: an unfinished turn (#582)', () => {
  const turn = (status: string) => ({
    turnKey: 'server-key',
    status,
    errorCode: null,
    canAutoResume: false,
  });

  function serverSays(status: string) {
    apiRequest.mockImplementation((config) =>
      config.url.endsWith('/turn')
        ? Promise.resolve(turn(status))
        : config.url.endsWith('/messages')
          ? Promise.resolve({
              items: [
                {
                  id: 'q1',
                  role: 'USER',
                  content: 'Ai còn nợ?',
                  createdAt: INSIGHT_DATE,
                },
              ],
            })
          : routeApiRequest(config),
    );
  }

  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      user: { role: 'FINANCE_MANAGER', subscriptionPlan: 'STARTER' },
    });
  });

  it.each([
    ['FAILED', 'Tiếp tục', 'resume', { manual: true }],
    ['CRASHED', 'Tiếp tục', 'resume', { manual: true }],
    ['EXPIRED', 'Chạy lại', 'rerun', {}],
  ])(
    '%s: the failure line offers "%s", which sends one request',
    async (status, label, path, body) => {
      serverSays(status);
      const fetchMock = vi
        .fn()
        .mockImplementation(async () =>
          sseResponse([{ event: 'stopped', data: {} }]),
        );
      vi.stubGlobal('fetch', fetchMock);
      renderPage();

      const button = await screen.findByRole('button', { name: label });
      // A native button inside the alert: announced with the line, and
      // reachable and pressable by keyboard.
      expect(screen.getByRole('alert')).toContainElement(button);
      expect(button.tagName).toBe('BUTTON');
      button.focus();
      expect(button).toHaveFocus();
      expect(button.className).toContain('focus-visible:');

      fireEvent.click(button);
      fireEvent.click(button);

      await waitFor(() =>
        expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toContain(`/turns/server-key/${path}`);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(body);
    },
  );

  it('RUNNING: shows and announces "Đang xử lý…", offers Stop and cannot send', async () => {
    serverSays('RUNNING');
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Đang xử lý…'),
    );
    expect(screen.getByRole('button', { name: 'Dừng' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Câu khác' },
    });
    expect(
      screen.queryByRole('button', { name: 'Gửi' }),
    ).not.toBeInTheDocument();
  });

  it('keeps a question refused with TURN_RUNNING in the composer', async () => {
    let running = false;
    apiRequest.mockImplementation((config) =>
      config.url.endsWith('/turn')
        ? Promise.resolve(running ? turn('RUNNING') : null)
        : routeApiRequest(config),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        running = true;
        return new Response(
          JSON.stringify({
            errorCode: 'CONFLICT',
            message: 'Đang trả lời câu khác.',
            details: { reason: 'TURN_RUNNING' },
          }),
          { status: 409 },
        );
      }),
    );
    renderPage();
    await screen.findByText(/bạn muốn xử lý công nợ nào/i);
    fireEvent.change(screen.getByLabelText(/nhập câu hỏi/i), {
      target: { value: 'Câu mới' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Đang xử lý…'),
    );
    expect(screen.getByLabelText(/nhập câu hỏi/i)).toHaveValue('Câu mới');
  });
});
