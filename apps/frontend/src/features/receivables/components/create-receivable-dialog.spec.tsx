import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CreateReceivableDialog } from './create-receivable-dialog';

const apiRequest = vi.fn();

vi.mock('@/lib/api-client', () => ({
  apiRequest: (...args: unknown[]) => apiRequest(...args),
  postWithIdempotency: (url: string, data?: unknown, headers?: unknown) =>
    apiRequest({
      url,
      method: 'POST',
      data,
      headers: { 'Idempotency-Key': 'test-key', ...(headers as object) },
    }),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { role: 'OWNER' } }),
}));

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <CreateReceivableDialog />
    </QueryClientProvider>,
  );
}

async function selectCustomer() {
  fireEvent.change(screen.getByLabelText('Tìm khách hàng'), {
    target: { value: 'An Phát' },
  });
  fireEvent.click(await screen.findByRole('combobox', { name: 'Khách hàng' }));
  fireEvent.click(
    await screen.findByRole('option', { name: 'Công ty An Phát' }),
  );
}

function mockCustomerSearch(result: () => Promise<unknown>) {
  apiRequest.mockImplementation(
    ({ url, method }: { url: string; method: string }) => {
      if (method === 'GET' && url === '/api/v1/customers') {
        return Promise.resolve({
          items: [{ id: 'c-123', name: 'Công ty An Phát' }],
          total: 1,
          page: 1,
          limit: 20,
        });
      }
      return result();
    },
  );
}

describe('CreateReceivableDialog', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('selects a searched customer by name while submitting its id', async () => {
    mockCustomerSearch(() => Promise.resolve({ id: 'r1' }));
    renderDialog();

    fireEvent.click(screen.getByText('Tạo khoản phải thu'));
    await selectCustomer();
    fireEvent.change(screen.getByLabelText(/số tiền/i), {
      target: { value: '50.000.000' },
    });
    fireEvent.change(screen.getByLabelText(/hạn thanh toán/i), {
      target: { value: '2026-09-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo khoản phải thu' }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerId: 'c-123',
            originalAmount: 50_000_000,
          }),
        }),
      ),
    );
    expect(screen.queryByLabelText(/mã khách hàng/i)).not.toBeInTheDocument();
  });

  it('hints the plain-number format for the amount field', async () => {
    mockCustomerSearch(() => Promise.resolve({ id: 'r1' }));
    renderDialog();

    fireEvent.click(screen.getByText('Tạo khoản phải thu'));

    expect(
      screen.getByText(/chấp nhận dấu chấm phân cách/),
    ).toBeInTheDocument();
  });

  it('hides the previous customer options once the search box is cleared', async () => {
    mockCustomerSearch(() => Promise.resolve({ id: 'r1' }));
    renderDialog();

    fireEvent.click(screen.getByText('Tạo khoản phải thu'));
    fireEvent.change(screen.getByLabelText('Tìm khách hàng'), {
      target: { value: 'An Phát' },
    });
    await screen.findByRole('combobox', { name: 'Khách hàng' });
    fireEvent.change(screen.getByLabelText('Tìm khách hàng'), {
      target: { value: '' },
    });

    await waitFor(() =>
      expect(
        screen.queryByRole('combobox', { name: 'Khách hàng' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('creates a receivable with the form values on submit', async () => {
    mockCustomerSearch(() => Promise.resolve({ id: 'r1' }));
    renderDialog();

    fireEvent.click(screen.getByText('Tạo khoản phải thu'));
    await selectCustomer();
    fireEvent.change(screen.getByLabelText(/số tiền/i), {
      target: { value: '50000000' },
    });
    fireEvent.change(screen.getByLabelText(/hạn thanh toán/i), {
      target: { value: '2026-09-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo khoản phải thu' }));

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          url: '/api/v1/receivables',
          method: 'POST',
          data: {
            customerId: 'c-123',
            originalAmount: 50_000_000,
            dueDate: '2026-09-01',
          },
        }),
      ),
    );
  });

  it('renders the error state when the create request fails', async () => {
    mockCustomerSearch(() => Promise.reject(new Error('boom')));
    renderDialog();

    fireEvent.click(screen.getByText('Tạo khoản phải thu'));
    await selectCustomer();
    fireEvent.change(screen.getByLabelText(/số tiền/i), {
      target: { value: '50000000' },
    });
    fireEvent.change(screen.getByLabelText(/hạn thanh toán/i), {
      target: { value: '2026-09-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo khoản phải thu' }));

    await waitFor(() =>
      expect(screen.getByRole('alert', { name: '' })).toHaveTextContent(
        'Không thể tạo khoản phải thu.',
      ),
    );
  });
});
