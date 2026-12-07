import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge, type StatusBadgeTone } from './status-badge';

describe('StatusBadge', () => {
  it('uses the shared tone surface for status labels', () => {
    render(<StatusBadge label="Đang thu" tone="info" />);

    expect(screen.getByText('Đang thu')).toHaveClass(
      'bg-info/10',
      'text-info-strong',
    );
  });

  it.each<[StatusBadgeTone, string]>([
    ['neutral', 'border-border'],
    ['info', 'border-info/30'],
    ['success', 'border-success/30'],
    ['warning', 'border-warning/30'],
    ['danger', 'border-destructive/30'],
  ])(
    'uses the shared %s outline and preserves caller styling',
    (tone, border) => {
      render(
        <StatusBadge label="Trạng thái" tone={tone} className="animate-in" />,
      );

      expect(screen.getByText('Trạng thái')).toHaveClass(border, 'animate-in');
      expect(screen.getByText('Trạng thái')).toHaveAttribute(
        'data-variant',
        'outline',
      );
    },
  );
});
