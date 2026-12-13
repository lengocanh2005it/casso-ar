import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklyCollectionReportTab } from './weekly-collection-report-tab';

const {
  useWeeklyCollectionReportSettings,
  useUpdateWeeklyCollectionReportSettings,
} = vi.hoisted(() => ({
  useWeeklyCollectionReportSettings: vi.fn(),
  useUpdateWeeklyCollectionReportSettings: vi.fn(),
}));

vi.mock('../api/use-settings', () => ({
  useWeeklyCollectionReportSettings,
  useUpdateWeeklyCollectionReportSettings,
}));

describe('WeeklyCollectionReportTab', () => {
  const update = vi.fn();

  beforeEach(() => {
    update.mockReset();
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
});
