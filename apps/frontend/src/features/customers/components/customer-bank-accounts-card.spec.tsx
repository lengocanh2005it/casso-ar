import { Role } from '@casso-ar/shared-types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerBankAccount } from '../types';
import { CustomerBankAccountsCard } from './customer-bank-accounts-card';

const { apiRequest, postWithIdempotency, useAuth } = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  postWithIdempotency: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  postWithIdempotency: (...args: unknown[]) => postWithIdempotency(...args),
  getApiErrorMessage: (error: unknown) => {
    if (
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      typeof (error as { response?: { data?: { message?: unknown } } }).response
        ?.data === 'object'
    ) {
      const msg = (error as { response: { data: { message?: unknown } } })
        .response.data.message;
      return typeof msg === 'string' ? msg : undefined;
    }
    return undefined;
  },
}));

vi.mock('@/contexts/auth-context', () => ({ useAuth }));

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(
      QueryClientProvider,
      { client: queryClient },
      children,
    );
  };
}

const activeAccount: CustomerBankAccount = {
  id: 'account-1',
  customerId: 'customer-1',
  accountNumberMasked: '******2233',
  isActive: true,
  createdAt: '2026-08-22T00:00:00.000Z',
  updatedAt: '2026-08-22T00:00:00.000Z',
};

const inactiveAccount: CustomerBankAccount = {
  id: 'account-2',
  customerId: 'customer-1',
  accountNumberMasked: '******8899',
  isActive: false,
  createdAt: '2026-08-22T00:00:00.000Z',
  updatedAt: '2026-08-22T00:00:00.000Z',
};

describe('CustomerBankAccountsCard', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    apiRequest.mockReset();
    postWithIdempotency.mockReset();
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
  });

  function renderCard(customerId = 'customer-1') {
    return render(<CustomerBankAccountsCard customerId={customerId} />, {
      wrapper: createWrapper(queryClient),
    });
  }

  it('shows a loading state while the list request is pending', () => {
    apiRequest.mockImplementationOnce(() => new Promise(() => {}));

    renderCard();

    expect(screen.getByRole('status')).toHaveTextContent(
      'Đang tải tài khoản ngân hàng…',
    );
  });

  it('hides write controls for a read-only role', async () => {
    useAuth.mockReturnValue({ user: { role: Role.VIEWER } });
    apiRequest.mockResolvedValueOnce({
      items: [activeAccount],
      total: 1,
    });

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    expect(screen.getByText('Đang hoạt động')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /thêm tài khoản/i }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /sửa/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /vô hiệu hóa/i })).toBeNull();
  });

  it('shows inactive status and a restore action', async () => {
    useAuth.mockReturnValue({ user: { role: Role.ACCOUNTANT } });
    apiRequest.mockResolvedValueOnce({
      items: [inactiveAccount],
      total: 1,
    });

    renderCard();

    expect(await screen.findByText('******8899')).toBeInTheDocument();
    expect(screen.getByText('Đã vô hiệu hóa')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `Khôi phục ${inactiveAccount.accountNumberMasked}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `Sửa ${inactiveAccount.accountNumberMasked}`,
      }),
    ).toBeInTheDocument();
  });

  it('offers retry when the list request fails', async () => {
    useAuth.mockReturnValue({ user: { role: Role.VIEWER } });
    apiRequest.mockRejectedValueOnce(new Error('network'));

    renderCard();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể tải tài khoản ngân hàng.',
    );
    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton).toBeInTheDocument();

    apiRequest.mockResolvedValueOnce({ items: [activeAccount], total: 1 });
    fireEvent.click(retryButton);

    expect(await screen.findByText('******2233')).toBeInTheDocument();
  });

  it('displays empty state and manage-only add button', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({ items: [], total: 0 });

    renderCard();

    expect(
      await screen.findByText('Chưa có tài khoản ngân hàng'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Thêm tài khoản' }),
    ).toHaveLength(1);
  });

  it('states that payer-account mapping is optional even when accounts exist', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({ items: [activeAccount], total: 1 });

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    expect(
      screen.getByText('Tài khoản ngân hàng của khách'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Không bắt buộc — dùng để tự động khớp giao dịch/),
    ).toBeInTheDocument();
  });

  it('gives the description the full card width instead of a column beside the add button', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({ items: [activeAccount], total: 1 });

    renderCard();

    await screen.findByText('******2233');
    const description = screen.getByText(
      /Không bắt buộc — dùng để tự động khớp giao dịch/,
    );
    const header = description.closest('[data-slot="card-header"]');
    // On a phone the old side-by-side header squeezed this text to ~150px.
    expect(description.parentElement).toBe(header);
    expect(
      screen.getByRole('button', { name: 'Thêm tài khoản' }).parentElement,
    ).not.toBe(header);
  });

  it('reassures in the empty state that matching works without a bank account', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({ items: [], total: 0 });

    renderCard();

    expect(
      await screen.findByText(
        'Không bắt buộc — việc khớp giao dịch vẫn hoạt động mà không cần thông tin này. Thêm tài khoản nếu bạn đã biết số khách dùng để chuyển khoản.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps manual add available as a secondary action', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({ items: [activeAccount], total: 1 });

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm tài khoản' }));

    expect(
      await screen.findByText('Thêm tài khoản ngân hàng'),
    ).toBeInTheDocument();
  });

  it('deactivates an active account after confirmation', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest
      .mockResolvedValueOnce({
        items: [activeAccount],
        total: 1,
      })
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        items: [{ ...activeAccount, isActive: false }],
        total: 1,
      });

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    const deactivateButton = screen.getByRole('button', {
      name: `Vô hiệu hóa ${activeAccount.accountNumberMasked}`,
    });
    fireEvent.click(deactivateButton);

    expect(
      await screen.findByText('Vô hiệu hóa tài khoản ngân hàng?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Tài khoản này sẽ không còn được dùng để tự động đối soát, nhưng vẫn được giữ trong lịch sử khách hàng.',
      ),
    ).toBeInTheDocument();

    const confirmButton = screen.getByRole('button', { name: 'Vô hiệu hóa' });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith({
        url: `/api/v1/customers/customer-1/bank-accounts/${activeAccount.id}`,
        method: 'DELETE',
        headers: { 'Idempotency-Key': expect.any(String) },
      });
    });
  });

  it('cancels deactivation when clicking Hủy in confirmation', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest.mockResolvedValueOnce({
      items: [activeAccount],
      total: 1,
    });

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    const deactivateButton = screen.getByRole('button', {
      name: `Vô hiệu hóa ${activeAccount.accountNumberMasked}`,
    });
    fireEvent.click(deactivateButton);

    expect(
      await screen.findByText('Vô hiệu hóa tài khoản ngân hàng?'),
    ).toBeInTheDocument();

    const cancelButton = screen.getByRole('button', { name: 'Hủy' });
    fireEvent.click(cancelButton);

    await waitFor(() => {
      expect(screen.queryByText('Vô hiệu hóa tài khoản ngân hàng?')).toBeNull();
    });
    expect(apiRequest).toHaveBeenCalledTimes(1);
  });

  it('keeps the deactivation confirmation open when the mutation fails', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest
      .mockResolvedValueOnce({
        items: [activeAccount],
        total: 1,
      })
      .mockRejectedValueOnce(new Error('network'));

    renderCard();

    expect(await screen.findByText('******2233')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: `Vô hiệu hóa ${activeAccount.accountNumberMasked}`,
      }),
    );
    expect(
      await screen.findByText('Vô hiệu hóa tài khoản ngân hàng?'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Vô hiệu hóa' }));

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.getByText('Vô hiệu hóa tài khoản ngân hàng?'),
    ).toBeInTheDocument();
  });

  it('reactivates an inactive account after confirmation', async () => {
    useAuth.mockReturnValue({ user: { role: Role.OWNER } });
    apiRequest
      .mockResolvedValueOnce({
        items: [inactiveAccount],
        total: 1,
      })
      .mockResolvedValueOnce({ ...inactiveAccount, isActive: true })
      .mockResolvedValueOnce({
        items: [{ ...inactiveAccount, isActive: true }],
        total: 1,
      });

    renderCard();

    expect(await screen.findByText('******8899')).toBeInTheDocument();
    const restoreButton = screen.getByRole('button', {
      name: `Khôi phục ${inactiveAccount.accountNumberMasked}`,
    });
    fireEvent.click(restoreButton);

    expect(
      await screen.findByText('Khôi phục tài khoản ngân hàng?'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Tài khoản này sẽ được dùng lại để tự động đối soát sau khi khôi phục.',
      ),
    ).toBeInTheDocument();

    const confirmButton = screen.getByRole('button', { name: 'Khôi phục' });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith({
        url: `/api/v1/customers/customer-1/bank-accounts/${inactiveAccount.id}`,
        method: 'PATCH',
        data: { isActive: true },
        headers: { 'Idempotency-Key': expect.any(String) },
      });
    });
  });

  it('does not tell a read-only role to add an account it cannot add', async () => {
    useAuth.mockReturnValue({ user: { role: Role.VIEWER } });
    apiRequest.mockResolvedValue({ items: [] });
    render(<CustomerBankAccountsCard customerId="customer-1" />, {
      wrapper: createWrapper(new QueryClient()),
    });

    expect(
      await screen.findByText('Chưa có tài khoản ngân hàng'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Thêm tài khoản/)).not.toBeInTheDocument();
  });
});
