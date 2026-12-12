import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Logo } from './logo';

describe('Logo', () => {
  it('renders the icon plus the "Casso AR" wordmark by default', () => {
    const { container } = render(<Logo />);
    // The icon is decorative next to the wordmark: AT must not announce a
    // second "CASSO" image beside the visible text.
    expect(container.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(
      screen.queryByRole('img', { name: 'CASSO' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Casso AR')).toBeInTheDocument();
  });

  it('renders only the icon mark with no wordmark when variant="icon"', () => {
    render(<Logo variant="icon" />);
    expect(screen.getByTitle('CASSO')).toBeInTheDocument();
    expect(screen.queryByText('Casso AR')).not.toBeInTheDocument();
  });

  it('renders the wordmark in the brand green by default', () => {
    render(<Logo />);
    expect(screen.getByText('Casso AR')).toHaveClass('text-primary');
  });
});
