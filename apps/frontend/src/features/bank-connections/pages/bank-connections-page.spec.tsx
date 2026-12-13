import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BankConnectionsPage } from './bank-connections-page';

const poll = vi.hoisted(() => ({ isPending: false }));
vi.mock('../api/use-bank-connections', () => ({
  usePollConnections: () => ({
    data: poll.isPending ? undefined : { items: [] },
    isError: false,
    isPending: poll.isPending,
  }),
}));
vi.mock('../components/connect-dialog', () => ({
  ConnectDialog: () => <button type="button">Kết nối ngân hàng</button>,
}));
vi.mock('../components/connection-table', () => ({
  ConnectionActions: () => null,
  hasSeveralAuthorizations: () => false,
  ConnectionTable: () => <div>Danh sách kết nối</div>,
}));

describe('BankConnectionsPage', () => {
  it('keeps the bank connection heading and status section available', () => {
    render(<BankConnectionsPage />);

    expect(
      screen.getByRole('heading', { name: 'Kết nối ngân hàng' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Trạng thái kết nối')).toBeInTheDocument();
    // With no connections yet, the empty state inside the table owns the
    // only connect CTA — the heading must not duplicate it.
    expect(
      screen.queryByRole('button', { name: 'Kết nối ngân hàng' }),
    ).not.toBeInTheDocument();
  });

  it('uses the shared table placeholder while connections load', () => {
    poll.isPending = true;
    render(<BankConnectionsPage />);

    expect(
      screen.getByRole('status', { name: 'Đang tải dữ liệu' }),
    ).toBeInTheDocument();
    poll.isPending = false;
  });
});
