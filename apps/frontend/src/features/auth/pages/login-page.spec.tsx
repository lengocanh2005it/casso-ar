import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/contexts/auth-context';
import { LoginPage } from './login-page';

const { getValidAccessToken, apiRequest, toastError } = vi.hoisted(() => ({
  getValidAccessToken: vi.fn(),
  apiRequest: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: toastError } }));

vi.mock('@/lib/api-client', async () => {
  const { getApiErrorCode, getApiErrorMessage } = await import(
    '@/test/api-error-mock'
  );
  return {
    authTokenManager: {
      getValidAccessToken,
      hasKnownSession: () => true,
      setAccessToken: vi.fn(),
      resetLogoutState: vi.fn(),
      markLogoutInitiated: vi.fn(),
      clearStaleRefreshSession: vi.fn(),
    },
    apiRequest,
    getApiErrorCode,
    getApiErrorMessage,
  };
});

function renderLogin() {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText(/email/i), {
    target: { value: 'owner@casso.vn' },
  });
  fireEvent.change(screen.getByLabelText(/mật khẩu/i), {
    target: { value: 'secret123' },
  });
  fireEvent.click(screen.getByRole('button', { name: /đăng nhập/i }));
}

describe('LoginPage', () => {
  beforeEach(() => {
    getValidAccessToken.mockReset();
    apiRequest.mockReset();
    toastError.mockReset();
    getValidAccessToken.mockResolvedValue(null);
  });

  it('treats login as successful even when the post-login /auth/me call fails', async () => {
    apiRequest.mockImplementation((config: { url: string }) => {
      if (config.url === '/api/v1/auth/login') {
        return Promise.resolve({ accessToken: 'access-token' });
      }
      return Promise.reject(new Error('me failed'));
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<div>dashboard</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() => expect(screen.getByText('dashboard')).toBeVisible());
    expect(
      screen.queryByText(/email hoặc mật khẩu không đúng/i),
    ).not.toBeInTheDocument();
  });

  it('shows an error when the login request itself fails', async () => {
    apiRequest.mockRejectedValue({
      response: { status: 401, data: { errorCode: 'UNAUTHORIZED' } },
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<div>dashboard</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByText(/email hoặc mật khẩu không đúng/i)).toBeVisible(),
    );
  });

  it('shows an inline error instead of submitting when fields are empty', async () => {
    renderLogin();

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: /đăng nhập/i }));

    await waitFor(() =>
      expect(
        screen.getByText('Vui lòng nhập email và mật khẩu.'),
      ).toBeVisible(),
    );
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('tells a rate-limited user to wait instead of blaming their password', async () => {
    apiRequest.mockRejectedValue({
      response: { status: 429, data: { errorCode: 'RATE_LIMIT_EXCEEDED' } },
    });
    renderLogin();

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() =>
      expect(
        screen.getByText(
          'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.',
        ),
      ).toBeVisible(),
    );
    expect(
      screen.queryByText(/email hoặc mật khẩu không đúng/i),
    ).not.toBeInTheDocument();
  });

  it('does not blame credentials when the server or network fails', async () => {
    apiRequest.mockRejectedValue(new Error('Network Error'));
    renderLogin();

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() =>
      expect(
        screen.getByText(
          'Không thể đăng nhập lúc này. Kiểm tra kết nối mạng rồi thử lại.',
        ),
      ).toBeVisible(),
    );
  });

  it('toasts and stays on the page when the organization is pending review', async () => {
    apiRequest.mockRejectedValue({
      response: {
        data: {
          errorCode: 'ORGANIZATION_PENDING_REVIEW',
          message: 'Tổ chức của bạn đang chờ được duyệt.',
        },
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/dashboard" element={<div>dashboard</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        'Tổ chức của bạn đang chờ được duyệt.',
      ),
    );
    expect(screen.queryByText('dashboard')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/email hoặc mật khẩu không đúng/i),
    ).not.toBeInTheDocument();
  });

  it('redirects to the OTP screen when the email is not verified', async () => {
    apiRequest.mockRejectedValue({
      response: {
        data: {
          errorCode: 'EMAIL_NOT_VERIFIED',
          message: 'Email chưa được xác thực.',
        },
      },
    });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/verify-email"
              element={<div>verify-email screen</div>}
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByLabelText(/email/i)).toBeVisible());
    fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByText('verify-email screen')).toBeVisible(),
    );
  });
});
