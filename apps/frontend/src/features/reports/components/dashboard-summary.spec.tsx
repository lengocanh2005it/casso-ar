import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DashboardSummary } from './dashboard-summary';

describe('DashboardSummary', () => {
  it('shows full exact monetary totals and forecasts', () => {
    render(
      <DashboardSummary
        summary={{
          totalOutstanding: '9007199254740993',
          totalOverdue: '12345678901234567890',
          overdueRate: 0.5,
          cashForecast: {
            forecast7d: '9007199254740993',
            forecast14d: '0',
            forecast30d: '12345678901234567890',
          },
          topOverdueCustomers: [],
          autoMatchRate: null,
          manualHandlingRate: null,
          reminderEffectiveness: null,
        }}
      />,
    );
    expect(screen.getAllByText('9.007.199.254.740.993 ₫')).toHaveLength(2);
    expect(screen.getAllByText('12.345.678.901.234.567.890 ₫')).toHaveLength(2);
  });

  it('explains a missing recovery rate instead of showing a dead dash', () => {
    render(
      <DashboardSummary
        summary={{
          totalOutstanding: '1000',
          totalOverdue: '0',
          overdueRate: 0,
          cashForecast: { forecast7d: '0', forecast14d: '0', forecast30d: '0' },
          topOverdueCustomers: [],
          autoMatchRate: null,
          manualHandlingRate: null,
          reminderEffectiveness: null,
        }}
      />,
    );

    // A dash alone reads as a broken tile; the reason is that this month has
    // no transactions or reminders yet. With all three empty the grid folds
    // into one message instead of three dead cards.
    expect(screen.getByTestId('reports-recovery-empty')).toHaveTextContent(
      'Chưa có giao dịch hay nhắc nợ trong tháng này',
    );
    expect(screen.queryByText('Khớp tự động')).not.toBeInTheDocument();
  });

  it('keeps the recovery cards as soon as one rate exists', () => {
    render(
      <DashboardSummary
        summary={{
          totalOutstanding: '1000',
          totalOverdue: '0',
          overdueRate: 0,
          cashForecast: { forecast7d: '0', forecast14d: '0', forecast30d: '0' },
          topOverdueCustomers: [],
          autoMatchRate: 0.75,
          manualHandlingRate: 0.25,
          reminderEffectiveness: null,
        }}
      />,
    );

    expect(screen.getByText('Khớp tự động')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
    // The one still-empty rate keeps its own explanation.
    expect(screen.getByText('Chưa có nhắc nợ tháng này')).toBeInTheDocument();
    expect(
      screen.queryByTestId('reports-recovery-empty'),
    ).not.toBeInTheDocument();
  });
});
