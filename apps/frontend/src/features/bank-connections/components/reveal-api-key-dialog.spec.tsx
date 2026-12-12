import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RevealApiKeyDialog } from './reveal-api-key-dialog';

const { revealCassoFlowApiKey } = vi.hoisted(() => ({
  revealCassoFlowApiKey: vi.fn(),
}));

vi.mock('../api/bank-connections-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/bank-connections-api')>()),
  revealCassoFlowApiKey,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderDialog() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RevealApiKeyDialog authorizationId="auth-1" />
    </QueryClientProvider>,
  );
}

async function revealKey() {
  fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));
  fireEvent.change(screen.getByLabelText(/mật khẩu/i), {
    target: { value: 'correct-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: /xác nhận/i }));
  await screen.findByDisplayValue('AK_CS.real-key');
}

describe('RevealApiKeyDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    revealCassoFlowApiKey.mockResolvedValue({ apiKey: 'AK_CS.real-key' });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('reveals the API key after submitting the password', async () => {
    renderDialog();
    await revealKey();
    expect(revealCassoFlowApiKey).toHaveBeenCalledWith('auth-1', {
      password: 'correct-password',
    });
  });

  it('clears the revealed key when the dialog is closed', async () => {
    renderDialog();
    await revealKey();

    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));

    expect(
      screen.queryByDisplayValue('AK_CS.real-key'),
    ).not.toBeInTheDocument();
  });

  it('discards a key that arrives after its dialog has closed', async () => {
    let finishReveal: (value: { apiKey: string }) => void = () => {};
    revealCassoFlowApiKey.mockReturnValueOnce(
      new Promise<{ apiKey: string }>((resolve) => {
        finishReveal = resolve;
      }),
    );
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));
    fireEvent.change(screen.getByLabelText(/mật khẩu/i), {
      target: { value: 'correct-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: /xác nhận/i }));
    await waitFor(() => expect(revealCassoFlowApiKey).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));

    await act(async () => finishReveal({ apiKey: 'AK_CS.real-key' }));
    fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));
    expect(
      screen.queryByDisplayValue('AK_CS.real-key'),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText(/mật khẩu/i)).toHaveValue('');
  });

  it('confirms a successful API key copy', async () => {
    renderDialog();
    await revealKey();
    fireEvent.click(screen.getByRole('button', { name: 'Sao chép' }));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'AK_CS.real-key',
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Đã sao chép mã kết nối.'),
    );
  });

  it.each(['denied', 'unavailable'])(
    'reports a %s clipboard failure',
    async (failure) => {
      if (failure === 'denied') {
        vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
          new Error('Clipboard denied'),
        );
      } else {
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
      }
      renderDialog();
      await revealKey();
      fireEvent.click(screen.getByRole('button', { name: 'Sao chép' }));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Không thể sao chép mã kết nối.',
        ),
      );
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it('shows an inline error when password verification fails', async () => {
    revealCassoFlowApiKey.mockRejectedValueOnce(new Error('Request failed'));
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));
    const passwordInput = screen.getByLabelText(/mật khẩu/i);
    fireEvent.change(passwordInput, {
      target: { value: 'wrong-password' },
    });
    fireEvent.submit(passwordInput.closest('form') as HTMLFormElement);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /không thể hiện mã kết nối/i,
    );
    expect(passwordInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('keeps password verification usable after a rejected request', async () => {
    revealCassoFlowApiKey.mockRejectedValueOnce(new Error('Request failed'));
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /hiện mã kết nối/i }));
    fireEvent.change(screen.getByLabelText(/mật khẩu/i), {
      target: { value: 'correct-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: /xác nhận/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        /không thể hiện mã kết nối/i,
      ),
    );
    expect(screen.getByLabelText(/mật khẩu/i)).toHaveValue('correct-password');
    fireEvent.click(screen.getByRole('button', { name: /xác nhận/i }));
    expect(
      await screen.findByDisplayValue('AK_CS.real-key'),
    ).toBeInTheDocument();
  });
});
