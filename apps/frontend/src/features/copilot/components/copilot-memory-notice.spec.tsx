import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CopilotMemoryChange } from '../types';
import { MessageList } from './message-list';

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  getApiErrorMessage: () => undefined,
}));
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    user: { id: 'user-1', role: 'VIEWER', organizationId: 'org-1' },
  }),
}));

const CREATED: CopilotMemoryChange = {
  memoryId: 'm-1',
  outcome: 'CREATED',
  content: 'Viết email ngắn gọn',
  previousContent: null,
  customerName: null,
};

let stored: string[] = [];

function renderNotice(change: Partial<CopilotMemoryChange> = {}) {
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MessageList
        messages={[
          {
            id: 'message-1',
            role: 'ASSISTANT',
            content: 'Vâng.',
            createdAt: '2026-12-22T00:00:00Z',
            memoryChanges: [{ ...CREATED, ...change }],
          },
        ]}
      />
    </QueryClientProvider>,
  );
}

describe('Copilot memory notice', () => {
  beforeEach(() => {
    stored = ['m-1'];
    apiRequest.mockReset();
    apiRequest.mockImplementation(async (config: { method: string }) => {
      if (config.method === 'POST') {
        stored = [];
        return { success: true };
      }
      return { items: stored.map((id) => ({ id })), limit: 30 };
    });
  });

  it('shows what was saved and undoes it with an idempotency key', async () => {
    renderNotice();
    expect(
      screen.getByText('Đã ghi nhớ: Viết email ngắn gọn'),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Hoàn tác ghi nhớ: Viết email ngắn gọn',
      }),
    );

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith({
        url: '/api/v1/copilot/memories/m-1/undo',
        method: 'POST',
        headers: { 'Idempotency-Key': expect.any(String) },
      }),
    );
    expect(await screen.findByText(/không còn hiệu lực/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hoàn tác/ })).toBeNull();
  });

  it('shows both contents when an entry was replaced', () => {
    renderNotice({
      outcome: 'REPLACED',
      previousContent: 'Viết email chi tiết',
      customerName: 'Công ty Tâm An',
    });
    expect(
      screen.getByText(
        'Đã thay (Công ty Tâm An): Viết email chi tiết → Viết email ngắn gọn',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Hoàn tác/ }),
    ).toBeInTheDocument();
  });

  it('offers no undo for a renewed entry', () => {
    renderNotice({ outcome: 'RENEWED' });
    expect(
      screen.getByText('Đã gia hạn ghi nhớ: Viết email ngắn gọn'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hoàn tác/ })).toBeNull();
  });

  it('hides undo in an old conversation once the entry is gone', async () => {
    stored = [];
    renderNotice();
    expect(await screen.findByText(/không còn hiệu lực/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hoàn tác/ })).toBeNull();
  });
});
