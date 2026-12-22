import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './settings-page';

const { setParam, useAuth, useUrlQueryParams } = vi.hoisted(() => ({
  setParam: vi.fn(),
  useAuth: vi.fn(),
  useUrlQueryParams: vi.fn(),
}));

vi.mock('@/contexts/auth-context', () => ({ useAuth }));
vi.mock('@/lib/use-url-query-params', () => ({ useUrlQueryParams }));
vi.mock('../components/appearance-tab', () => ({
  AppearanceTab: () => <div>Appearance panel</div>,
}));
vi.mock('../components/pending-ownership-transfer-banner', () => ({
  PendingOwnershipTransferBanner: () => null,
}));

describe('SettingsPage mobile navigation', () => {
  beforeEach(() => {
    useAuth.mockReturnValue({ user: { role: 'OWNER' } });
    useUrlQueryParams.mockReturnValue({
      searchParams: new URLSearchParams('tab=webhook-inbox'),
      setParam,
    });
  });

  it('keeps the active tab visible and hides other tabs until expanded', () => {
    render(<SettingsPage />);

    expect(
      screen.getByRole('button', { name: 'Xem thêm 7 mục' }),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.getByRole('button', { name: 'Xem thêm 7 mục' }).className,
    ).toMatch(/(^|\s)min-h-11(\s|$)/);
    expect(
      screen.getByRole('tab', { name: 'Giao dịch nhận vào' }),
    ).not.toHaveClass('max-xl:hidden');
    expect(screen.getByRole('tab', { name: 'Thanh toán' })).toHaveClass(
      'max-xl:hidden',
    );
    expect(
      screen.getByRole('button', { name: 'Xem thêm 7 mục' }).parentElement,
    ).toHaveClass('xl:hidden');
    expect(screen.getByRole('tablist')).toHaveClass('tabs-scrollable');
  });

  it('expands the complete tab list on demand and collapses it again', () => {
    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm 7 mục' }));
    expect(screen.getByRole('button', { name: 'Thu gọn' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Thanh toán' })).not.toHaveClass(
      'max-xl:hidden',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
    expect(
      screen.getByRole('button', { name: 'Xem thêm 7 mục' }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the expanded list after a tab is selected', () => {
    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm 7 mục' }));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Thanh toán' }));

    expect(setParam).toHaveBeenCalledWith('tab', 'billing');
    expect(
      screen.getByRole('button', { name: 'Xem thêm 7 mục' }),
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it.each(['OWNER', 'FINANCE_MANAGER', 'ACCOUNTANT', 'SALES_REP', 'VIEWER'])(
    'opens the Copilot tab for %s, who can manage their own memory',
    (role) => {
      useAuth.mockReturnValue({ user: { role } });
      render(<SettingsPage />);
      expect(screen.getByRole('tab', { name: 'Copilot' })).toBeEnabled();
    },
  );

  it('blocks Billing for users without SUBSCRIPTION_MANAGE', () => {
    useAuth.mockReturnValue({ user: { role: 'VIEWER' } });
    useUrlQueryParams.mockReturnValue({
      searchParams: new URLSearchParams('tab=billing'),
      setParam,
    });

    render(<SettingsPage />);

    expect(screen.getByRole('tab', { name: 'Thanh toán' })).toBeDisabled();
    expect(setParam).toHaveBeenCalledWith('tab', 'appearance');
    expect(
      screen.queryByText('Lịch sử thanh toán gói'),
    ).not.toBeInTheDocument();
  });
});
