import { render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { describe, expect, it } from 'vitest';
import { withPageSuspense } from './index';

const PendingPage = lazy(() => new Promise<never>(() => {}));

describe('page suspense', () => {
  it('announces the default loading state while a page loads', () => {
    render(withPageSuspense(<PendingPage />));

    expect(screen.getByRole('status')).toHaveTextContent('Đang tải trang…');
  });

  it('preserves a route-specific loading fallback', () => {
    render(withPageSuspense(<PendingPage />, <p>Đang tải khách hàng…</p>));

    expect(screen.getByText('Đang tải khách hàng…')).toBeInTheDocument();
  });
});
