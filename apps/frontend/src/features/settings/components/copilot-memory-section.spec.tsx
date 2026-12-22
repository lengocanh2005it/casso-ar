import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CopilotSettingsTab } from './copilot-settings-tab';

const { apiRequest, mockUseAuth } = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  mockUseAuth: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  getApiErrorMessage: () => undefined,
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => mockUseAuth() }));

const item = (id: string, content: string, extra = {}) => ({
  id,
  content,
  appliesToCustomer: false,
  customerName: null,
  createdAt: '2026-12-22T00:00:00.000Z',
  expiresAt: '2027-06-20T00:00:00.000Z',
  ...extra,
});

let items: ReturnType<typeof item>[] = [];

function renderTab(role = 'VIEWER') {
  mockUseAuth.mockReturnValue({
    user: { id: 'user-1', role, organizationId: 'org-1' },
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <CopilotSettingsTab />
    </QueryClientProvider>,
  );
}

const writes = () =>
  apiRequest.mock.calls.filter(([config]) => config.method === 'DELETE');

describe('CopilotMemorySection', () => {
  beforeEach(() => {
    items = [
      item('m-1', 'Viết email ngắn gọn'),
      item('m-2', 'Gọi là anh Tâm', {
        appliesToCustomer: true,
        customerName: 'Công ty Tâm An',
      }),
      item('m-3', 'Dùng giọng thân thiện', { appliesToCustomer: true }),
    ];
    apiRequest.mockReset();
    apiRequest.mockImplementation(
      async ({ url, method }: { url: string; method: string }) => {
        if (method === 'DELETE') {
          items = url.endsWith('/memories')
            ? []
            : items.filter(({ id }) => !url.endsWith(id));
          return { success: true };
        }
        return url === '/api/v1/copilot/memories'
          ? { items, limit: 30 }
          : { defaultTone: null, defaultLanguage: null };
      },
    );
  });

  it.each(['OWNER', 'FINANCE_MANAGER', 'ACCOUNTANT', 'SALES_REP', 'VIEWER'])(
    'lists memory with scope and expiry for %s',
    async (role) => {
      renderTab(role);

      const list = await screen.findByRole('list', { name: 'Copilot ghi nhớ' });
      const rows = within(list).getAllByRole('listitem');
      expect(rows).toHaveLength(3);
      expect(rows[0]).toHaveTextContent('Viết email ngắn gọn');
      expect(rows[0]).toHaveTextContent('Áp dụng chung');
      expect(rows[0]).toHaveTextContent('Hết hạn 20/06/2027');
      expect(rows[1]).toHaveTextContent('Công ty Tâm An');
      expect(rows[2]).toHaveTextContent('Khách hàng bạn không còn được xem');
      expect(screen.getByText(/3\/30/)).toBeInTheDocument();
      // Nói rõ phạm vi áp dụng, gồm cả nơi không áp dụng.
      expect(screen.getByText(/mọi cuộc trò chuyện/)).toHaveTextContent(
        /không áp dụng.*viết lại nháp.*nháp hàng loạt/i,
      );
    },
  );

  it('deletes one entry', async () => {
    renderTab();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Xoá ghi nhớ: Viết email ngắn gọn',
      }),
    );

    await waitFor(() =>
      expect(screen.queryByText('Viết email ngắn gọn')).toBeNull(),
    );
    expect(writes()).toEqual([
      [
        {
          url: '/api/v1/copilot/memories/m-1',
          method: 'DELETE',
          headers: { 'Idempotency-Key': expect.any(String) },
        },
      ],
    ]);
  });

  it('deletes everything only after confirmation', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Xoá tất cả' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(writes()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(writes()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Xoá tất cả' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Xoá tất cả',
      }),
    );

    expect(
      await screen.findByText(/Copilot chưa ghi nhớ điều gì/),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Xoá tất cả' })).toBeNull();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    apiRequest.mockRejectedValue(new Error('offline'));
    renderTab();
    expect(
      await screen.findByText('Không thể tải ghi nhớ của Copilot.'),
    ).toBeInTheDocument();
  });
});
