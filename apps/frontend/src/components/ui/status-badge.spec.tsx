import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it('uses the shared tone surface for status labels', () => {
    render(<StatusBadge label="Đang thu" tone="info" />);

    expect(screen.getByText('Đang thu')).toHaveClass(
      'bg-info/10',
      'text-info-strong',
    );
  });
});
