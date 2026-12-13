import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklyCollectionReportTab } from './weekly-collection-report-tab';

const {
  useWeeklyCollectionReportSettings,
  useUpdateWeeklyCollectionReportSettings,
  useAuth,
} = vi.hoisted(() => ({
  useWeeklyCollectionReportSettings: vi.fn(),
  useUpdateWeeklyCollectionReportSettings: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('../api/use-settings', () => ({
  useWeeklyCollectionReportSettings,
  useUpdateWeeklyCollectionReportSettings,
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth }));

describe('WeeklyCollectionReportTab', () => {
  const update = vi.fn();

  beforeEach(() => {
    update.mockReset();
    useAuth.mockReturnValue({ user: { role: 'FINANCE_MANAGER' } });
    useWeeklyCollectionReportSettings.mockReturnValue({
      data: { enabled: false, inAppEnabled: true, emailEnabled: false },
      isPending: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    useUpdateWeeklyCollectionReportSettings.mockReturnValue({
      mutate: update,
      isPending: false,
    });
  });

  it('shows defaults and saves the selected channels', () => {
    render(<WeeklyCollectionReportTab />);

    expect(
      screen.getByRole('heading', { name: 'Báo cáo thu hồi hàng tuần' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'Bật báo cáo hàng tuần' }),
    ).not.toBeChecked();
    expect(
      screen.getByRole('switch', { name: 'Thông báo trong ứng dụng' }),
    ).toBeChecked();

    fireEvent.click(
      screen.getByRole('switch', { name: 'Bật báo cáo hàng tuần' }),
    );

    expect(update).toHaveBeenCalledWith({
      enabled: true,
      inAppEnabled: true,
      emailEnabled: false,
    });
  });

  it('hides the controls from a role without management permission', () => {
    useAuth.mockReturnValue({ user: { role: 'ACCOUNTANT' } });

    const { container } = render(<WeeklyCollectionReportTab />);

    expect(container).toBeEmptyDOMElement();
  });
});
