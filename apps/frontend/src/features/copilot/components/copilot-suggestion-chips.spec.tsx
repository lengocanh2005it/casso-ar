import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CopilotSuggestionChips } from './copilot-suggestion-chips';

describe('CopilotSuggestionChips', () => {
  it('renders one chip per suggestion', () => {
    render(
      <CopilotSuggestionChips
        suggestions={['Xem lịch sử thanh toán.', 'Soạn email nhắc.']}
        onSelect={vi.fn()}
      />,
    );

    expect(
      screen.getAllByRole('button').map((chip) => chip.textContent),
    ).toEqual(['Xem lịch sử thanh toán.', 'Soạn email nhắc.']);
  });

  it('fills the composer on click and never sends on its own', () => {
    const onSelect = vi.fn();
    render(
      <CopilotSuggestionChips
        suggestions={['Xem lịch sử thanh toán.']}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole('button'));

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('Xem lịch sử thanh toán.');
  });

  it('renders nothing without suggestions', () => {
    const { container } = render(
      <CopilotSuggestionChips suggestions={[]} onSelect={vi.fn()} />,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
