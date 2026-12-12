import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { MobileSidebarWrapper } from './mobile-sidebar';

describe('MobileSidebarWrapper', () => {
  it('keeps the drawer width aligned with the sidebar content', () => {
    render(
      <MemoryRouter>
        <MobileSidebarWrapper>
          <div>Sidebar content</div>
        </MobileSidebarWrapper>
      </MemoryRouter>,
    );

    const trigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    expect(trigger).toHaveClass('min-h-11', 'min-w-11');
    fireEvent.click(trigger);

    expect(screen.getByRole('dialog')).toHaveClass(
      'w-64',
      'max-w-[calc(100vw-1rem)]',
      'pt-[env(safe-area-inset-top)]',
      'pb-[env(safe-area-inset-bottom)]',
    );
  });

  it('closes the drawer after navigating from a menu link', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MobileSidebarWrapper>
          <Link to="/customers">Khách hàng</Link>
        </MobileSidebarWrapper>
        <Routes>
          <Route path="/" element={null} />
          <Route path="customers" element={<div>Customers page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mở menu điều hướng' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Khách hàng' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Customers page')).toBeInTheDocument();
    // Focus must not bounce back to the hamburger: the layout moves it to
    // the new page's main region on route change.
    expect(
      screen.getByRole('button', { name: 'Mở menu điều hướng' }),
    ).not.toHaveFocus();
  });
});
