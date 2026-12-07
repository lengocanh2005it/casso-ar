import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TruncatedCopyId } from './truncated-copy-id';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe('TruncatedCopyId', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('gives the copy control a hover and focus affordance', () => {
    render(<TruncatedCopyId id="abcdef1234567890" />);

    const trigger = screen.getByRole('button');
    const cls = String(trigger.className);

    // It sits inside table cells and inline prose, so it needs both a pointer
    // hover and a visible focus ring to read as interactive.
    expect(cls).toMatch(/hover:/);
    expect(cls).toMatch(/focus-visible:ring-/);
  });

  it('confirms that the complete identifier was copied', async () => {
    render(<TruncatedCopyId id="abcdef1234567890" />);
    fireEvent.click(screen.getByRole('button'));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'abcdef1234567890',
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Đã sao chép mã.'),
    );
  });

  it.each(['denied', 'unavailable'])(
    'explains a %s clipboard failure',
    async (failure) => {
      if (failure === 'denied') {
        vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
          new Error('Clipboard denied'),
        );
      } else {
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
      }
      render(<TruncatedCopyId id="abcdef1234567890" />);
      fireEvent.click(screen.getByRole('button'));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith('Không thể sao chép mã.'),
      );
      expect(toast.success).not.toHaveBeenCalled();
    },
  );
});
