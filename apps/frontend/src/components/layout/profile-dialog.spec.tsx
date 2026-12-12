import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileDialog } from './profile-dialog';

const { useAuth, updateMutateAsync, uploadMutateAsync } = vi.hoisted(() => ({
  useAuth: vi.fn(),
  updateMutateAsync: vi.fn(),
  uploadMutateAsync: vi.fn(),
}));

vi.mock('@/contexts/auth-context', () => ({ useAuth }));
vi.mock('@/features/profile/api/use-update-profile', () => ({
  useUpdateProfile: () => ({
    isPending: false,
    mutateAsync: updateMutateAsync,
  }),
}));
vi.mock('@/features/profile/api/use-upload-avatar', () => ({
  useUploadAvatar: () => ({
    isPending: false,
    mutateAsync: uploadMutateAsync,
  }),
}));
vi.mock('@/features/profile/components/change-password-form', () => ({
  ChangePasswordForm: () => null,
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}));
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

describe('ProfileDialog', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = vi.fn(() => 'blob:avatar-preview');
        static revokeObjectURL = vi.fn();
      },
    );
    updateMutateAsync.mockReset().mockResolvedValue(undefined);
    uploadMutateAsync.mockReset().mockResolvedValue(undefined);
    useAuth.mockReturnValue({
      user: {
        id: 'user-1',
        email: 'owner@congtyb.vn',
        name: 'Nguyễn Văn A',
        avatarUrl: null,
        role: 'OWNER',
        organizationId: 'org-1',
        organizationName: 'Công ty B',
        subscriptionPlan: 'BUSINESS',
        bankingLinked: false,
      },
      logout: vi.fn(),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('provides an accessible description for the account dialog', () => {
    render(<ProfileDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Cập nhật thông tin cá nhân và thông tin doanh nghiệp của bạn.',
    );
  });

  it('saves an edited profile for an authenticated user', async () => {
    render(<ProfileDialog open onOpenChange={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Nguyễn Văn B' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(updateMutateAsync).toHaveBeenCalledWith({
        name: 'Nguyễn Văn B',
        organizationName: 'Công ty B',
      });
    });
  });

  it('discards unsaved fields when the account dialog is closed', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <ProfileDialog open onOpenChange={onOpenChange} />,
    );
    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Tên chưa lưu' },
    });

    rerender(<ProfileDialog open={false} onOpenChange={onOpenChange} />);
    rerender(<ProfileDialog open onOpenChange={onOpenChange} />);

    expect(screen.getByLabelText('Họ và tên')).toHaveValue('Nguyễn Văn A');
  });

  it('keeps edits available when a profile save fails', async () => {
    updateMutateAsync.mockRejectedValueOnce(new Error('Network unavailable'));
    const onOpenChange = vi.fn();
    render(<ProfileDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Nguyễn Văn B' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => expect(updateMutateAsync).toHaveBeenCalledOnce());
    expect(screen.getByLabelText('Họ và tên')).toHaveValue('Nguyễn Văn B');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('releases the pending avatar preview when the dialog closes', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <ProfileDialog open onOpenChange={onOpenChange} />,
    );
    const input = document.querySelector('input[type="file"]');
    expect(input).not.toBeNull();
    if (!input) throw new Error('Avatar file input is missing');
    fireEvent.change(input, {
      target: {
        files: [new File(['photo'], 'avatar.png', { type: 'image/png' })],
      },
    });
    // InitialsAvatar is decorative (adjacent name text carries the info),
    // so the preview img has no accessible name; assert its src directly.
    // (The dialog portals outside the RTL container, hence document.)
    expect(
      document.querySelector('img[src="blob:avatar-preview"]'),
    ).not.toBeNull();

    rerender(<ProfileDialog open={false} onOpenChange={onOpenChange} />);
    rerender(<ProfileDialog open onOpenChange={onOpenChange} />);

    expect(document.querySelector('img[src="blob:avatar-preview"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:avatar-preview');
    expect(uploadMutateAsync).not.toHaveBeenCalled();
  });

  it('keeps a reopened dialog open when an earlier save finishes', async () => {
    let finishSave!: () => void;
    updateMutateAsync.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
    );
    const onOpenChange = vi.fn();
    const { rerender } = render(
      <ProfileDialog open onOpenChange={onOpenChange} />,
    );
    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Tên lần lưu trước' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    rerender(<ProfileDialog open={false} onOpenChange={onOpenChange} />);
    rerender(<ProfileDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText('Họ và tên'), {
      target: { value: 'Tên đang chỉnh sửa' },
    });

    await act(async () => finishSave());

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Họ và tên')).toHaveValue(
      'Tên đang chỉnh sửa',
    );
  });

  it('shows the subscription tier in Vietnamese', () => {
    render(<ProfileDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Chuyên nghiệp')).toBeInTheDocument();
    expect(screen.queryByText('BUSINESS')).not.toBeInTheDocument();
  });

  it('shows a Vietnamese role label for a non-owner account', () => {
    useAuth.mockReturnValue({
      user: {
        id: 'user-2',
        email: 'accountant@congtyb.vn',
        name: 'Kế toán',
        avatarUrl: null,
        role: 'ACCOUNTANT',
        organizationId: 'org-1',
        organizationName: 'Công ty B',
        subscriptionPlan: 'FREE',
        bankingLinked: false,
      },
      logout: vi.fn(),
    });

    render(<ProfileDialog open onOpenChange={vi.fn()} />);

    expect(
      screen.getByText('Kế toán', { selector: 'span' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('ACCOUNTANT')).not.toBeInTheDocument();
  });
});
