import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CopilotSettingsTab } from './copilot-settings-tab';

const { apiRequest, mockUseAuth } = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  mockUseAuth: vi.fn(() => ({
    user: { role: 'OWNER', organizationId: 'org-1' },
  })),
}));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  getApiErrorMessage: () => undefined,
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => mockUseAuth() }));

const SETTINGS = { defaultTone: 'FIRM', defaultLanguage: 'EN' };

function renderTab() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <CopilotSettingsTab />
    </QueryClientProvider>,
  );
}

describe('CopilotSettingsTab', () => {
  beforeEach(() => {
    apiRequest.mockReset();
    // The tab also loads the user's own Copilot memory (#583).
    apiRequest.mockImplementation(async ({ url }: { url: string }) =>
      url === '/api/v1/copilot/memories' ? { items: [], limit: 30 } : SETTINGS,
    );
  });

  it('loads the organization defaults into the selects', async () => {
    renderTab();

    expect(
      await screen.findByRole('combobox', { name: 'Giọng điệu mặc định' }),
    ).toHaveTextContent('Cương quyết');
    expect(
      screen.getByRole('combobox', { name: 'Ngôn ngữ mặc định' }),
    ).toHaveTextContent('Tiếng Anh');
  });

  it('saves the changed default with an idempotency key', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    renderTab();

    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu mặc định' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Lịch sự' }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/api/v1/copilot/settings',
          method: 'PATCH',
          // Only the changed field: a full object would revert another
          // manager's concurrent save of the untouched field.
          data: { defaultTone: 'POLITE' },
          headers: { 'Idempotency-Key': expect.any(String) },
        }),
      ),
    );
  });

  it('hides the write controls for users without REMINDER_POLICY_WRITE', async () => {
    mockUseAuth.mockReturnValue({
      user: { role: 'VIEWER', organizationId: 'org-1' },
    });
    renderTab();

    expect(await screen.findByText('Mặc định Copilot')).toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Giọng điệu mặc định' }),
    ).not.toBeInTheDocument();
    // No select means no write path at all.
    expect(apiRequest).not.toHaveBeenCalledWith(
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});
