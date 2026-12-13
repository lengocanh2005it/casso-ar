import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QueryError } from './query-error';

describe('QueryError', () => {
  it('announces the error and exposes a retry action', () => {
    const onRetry = vi.fn();
    render(
      <QueryError
        message="Không thể tải dữ liệu."
        onRetry={onRetry}
        isRetrying
      />,
    );

    // role="alert" is implicitly assertive; no redundant polite live region.
    expect(screen.getByRole('alert')).not.toHaveAttribute('aria-live');
    expect(screen.getByText('Không thể tải dữ liệu.')).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Đang thử lại…' });
    expect(retry).toBeDisabled();

    fireEvent.click(retry);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
