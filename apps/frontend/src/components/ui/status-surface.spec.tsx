import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusSurface } from './status-surface';

describe('StatusSurface', () => {
  it('preserves live-region semantics and actions in a warning panel', () => {
    render(
      <StatusSurface tone="warning" role="status" className="mb-4">
        Chưa kết nối ngân hàng
        <button type="button">Kết nối</button>
      </StatusSurface>,
    );

    expect(screen.getByRole('status')).toHaveClass(
      'border-warning/30',
      'bg-warning/10',
      'text-warning-strong',
      'mb-4',
    );
    expect(screen.getByRole('button', { name: 'Kết nối' })).toBeEnabled();
  });

  it('supports an accessible error message', () => {
    render(
      <StatusSurface tone="danger" role="alert" aria-label="Lỗi tải bản nháp">
        Thử tải lại bản nháp
      </StatusSurface>,
    );

    expect(screen.getByRole('alert', { name: 'Lỗi tải bản nháp' })).toHaveClass(
      'border-destructive/30',
      'bg-destructive/10',
      'text-destructive-strong',
    );
  });
});
