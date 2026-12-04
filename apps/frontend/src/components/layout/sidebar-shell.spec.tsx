import { render, screen } from '@testing-library/react';
import { LayoutDashboard, Settings } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { SidebarShell } from './sidebar-shell';

describe('SidebarShell', () => {
  it('keeps collapsed navigation links named for assistive technology', () => {
    render(
      <MemoryRouter>
        <SidebarShell
          collapsed
          items={[{ to: '/settings', label: 'Cài đặt', icon: Settings }]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Cài đặt' })).toHaveAttribute(
      'href',
      '/settings',
    );
  });

  it('can preview a different active route without changing the router location', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <SidebarShell
          items={[
            { to: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard },
            { to: '/settings', label: 'Cài đặt', icon: Settings },
          ]}
          activePath="/dashboard"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Tổng quan' })).toHaveClass(
      'bg-primary/10',
    );
    expect(screen.getByRole('link', { name: 'Tổng quan' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Cài đặt' })).not.toHaveClass(
      'bg-primary/10',
    );
    expect(screen.getByRole('link', { name: 'Cài đặt' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('navigation')).toHaveClass(
      'min-h-0',
      'overflow-y-auto',
    );
  });
});
