import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReceivablePayments } from './receivable-payments';

const apiRequest = vi.fn();

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { organizationId: 'org-1' } }),
}));

function renderPayments() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ReceivablePayments receivableId="r1" />
    </QueryClientProvider>,
  );
}

describe('ReceivablePayments', () => {
  it('shows an error with retry instead of a false empty state when loading fails', async () => {
    apiRequest.mockRejectedValue(new Error('boom'));

    renderPayments();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByText('Chưa có khoản thanh toán.'),
    ).not.toBeInTheDocument();
  });

  it('resolves a manual allocation to the organization member who made it', async () => {
    const bankTransactionId = '77b1de38-2ace-4b6d-b6b3-cf81d70b1024';
    apiRequest.mockImplementation(({ url }: { url: string }) => {
      if (url.includes('/members'))
        return Promise.resolve({
          items: [{ userId: 'user-1', name: 'Nguyễn Minh Anh', role: 'OWNER' }],
        });
      return Promise.resolve({
        id: 'r1',
        allocations: [
          {
            id: 'pa1',
            paymentId: 'p1',
            payerName: 'Công ty An Phát',
            bankTransactionId,
            receivedAt: '2026-08-01T00:00:00Z',
            allocatedAmount: 20_000_000,
            allocatedAt: '2026-08-01T00:00:00Z',
            allocatedByUserId: 'user-1',
          },
        ],
      });
    });

    renderPayments();

    expect(await screen.findByText('Công ty An Phát')).toBeInTheDocument();
    expect(await screen.findByText('Nguyễn Minh Anh')).toBeInTheDocument();
    expect(screen.queryByText(bankTransactionId)).not.toBeInTheDocument();
    // Internal entity ids (bank transaction / payment UUIDs) are not
    // actionable for business users — payer name identifies the payment.
    expect(
      screen.queryByRole('button', { name: /Sao chép mã/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('user-1')).not.toBeInTheDocument();
  });

  it('falls back to a departed-member label when the actor is no longer a member', async () => {
    apiRequest.mockImplementation(({ url }: { url: string }) => {
      if (url.includes('/members')) return Promise.resolve({ items: [] });
      return Promise.resolve({
        id: 'r1',
        allocations: [
          {
            id: 'pa1',
            paymentId: 'p1',
            allocatedAmount: 20_000_000,
            allocatedAt: '2026-08-01T00:00:00Z',
            allocatedByUserId: 'user-gone',
          },
        ],
      });
    });

    renderPayments();

    expect(
      await screen.findByText('Người dùng đã rời tổ chức'),
    ).toBeInTheDocument();
  });
});
