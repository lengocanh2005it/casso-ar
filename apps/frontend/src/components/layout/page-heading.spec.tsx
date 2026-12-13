import { render, screen } from '@testing-library/react';
import { BarChart3, Users } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { PageHeading } from './page-heading';

describe('PageHeading', () => {
  it('allows the heading and action group to wrap within narrow content areas', () => {
    const { container } = render(
      <PageHeading
        eyebrow="CÔNG NỢ"
        title="Theo dõi công nợ khách hàng"
        actions={<button type="button">Tạo khoản phải thu</button>}
      />,
    );
    expect(container.firstElementChild).toHaveClass('sm:flex-wrap');
    expect(screen.getByText('CÔNG NỢ')).toHaveClass('tracking-[0.06em]');
    expect(screen.getByRole('heading').parentElement).toHaveClass('min-w-0');
    expect(screen.getByRole('button').parentElement).toHaveClass('max-w-full');
  });

  it('fades up on mount like the section cards below it', () => {
    const { container } = render(
      <PageHeading eyebrow="EYEBROW" title="Title" />,
    );
    expect(container.firstElementChild).toHaveClass('animate-fade-up');
  });

  it('renders no icon when icon is omitted', () => {
    const { container } = render(
      <PageHeading eyebrow="EYEBROW" title="Title" />,
    );
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders the icon when provided', () => {
    const { container } = render(
      <PageHeading eyebrow="EYEBROW" title="Title" icon={Users} />,
    );
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('supports semantic icon tones', () => {
    render(
      <PageHeading
        eyebrow="BÁO CÁO"
        title="Báo cáo"
        icon={BarChart3}
        tone="info"
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Báo cáo' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('header-icon')).toHaveClass('text-info-strong');
  });
});
