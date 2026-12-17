import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AiUsageAggregateItem } from '../api/admin-api';
import {
  AdminUsageCharts,
  MAX_ORGANIZATION_BARS,
  rollUpByOrganization,
} from './admin-usage-charts';

function usage(
  organizationId: string,
  organizationName: string,
  model: string,
  requestCount: number,
): AiUsageAggregateItem {
  return {
    organizationId,
    organizationName,
    model,
    requestCount,
    totalTokens: requestCount * 100,
    errorCount: 0,
  };
}

describe('AdminUsageCharts', () => {
  it('renders accessible empty states for both charts', () => {
    render(<AdminUsageCharts topOrganizations={[]} trend={[]} />);

    expect(screen.getByText(/tổ chức dùng ai nhiều nhất/i)).toBeInTheDocument();
    expect(screen.getByText(/xu hướng dùng ai theo ngày/i)).toBeInTheDocument();
    expect(screen.getAllByText(/chưa có dữ liệu sử dụng/i)).toHaveLength(2);
    expect(screen.getAllByTestId('empty-state')).toHaveLength(2);
  });

  it('rolls the per-model usage rows up into one bar per organization', () => {
    const rolled = rollUpByOrganization([
      usage('org-a', 'Alpha', 'gemini-flash', 3),
      usage('org-a', 'Alpha', 'gemini-lite', 4),
      usage('org-b', 'Beta', 'gpt-4o-mini', 2),
    ]);

    expect(rolled).toEqual([
      {
        organizationId: 'org-a',
        organizationName: 'Alpha',
        columnLabel: 'Alpha',
        requestCount: 7,
      },
      {
        organizationId: 'org-b',
        organizationName: 'Beta',
        columnLabel: 'Beta',
        requestCount: 2,
      },
    ]);
  });

  it('keeps the busiest organizations when there are more than fit on the axis', () => {
    const rolled = rollUpByOrganization([
      usage('org-a', 'Alpha', 'm', 1),
      usage('org-b', 'Beta', 'm', 5),
      usage('org-c', 'Gamma', 'm', 3),
      usage('org-d', 'Delta', 'm', 4),
      usage('org-e', 'Epsilon', 'm', 9),
      usage('org-f', 'Zeta', 'm', 2),
      usage('org-g', 'Eta', 'm', 7),
      usage('org-h', 'Theta', 'm', 6),
    ]);

    expect(rolled).toHaveLength(MAX_ORGANIZATION_BARS);
    // Sorted by volume, so the heaviest callers survive the cut.
    expect(rolled.map((entry) => entry.organizationName)).toEqual([
      'Epsilon',
      'Eta',
      'Theta',
      'Beta',
      'Delta',
      'Gamma',
    ]);
  });

  it('exposes both charts as images with screen-reader tables', () => {
    render(
      <AdminUsageCharts
        topOrganizations={[
          usage('org-a', 'Alpha', 'm', 7),
          usage('org-b', 'Beta', 'm', 2),
        ]}
        trend={[
          { date: '2026-12-01', requestCount: 3, totalTokens: 300 },
          { date: '2026-12-02', requestCount: 5, totalTokens: 500 },
        ]}
      />,
    );

    expect(
      screen.getByRole('img', {
        name: /tổ chức dùng ai nhiều nhất trong 7 ngày/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', {
        name: /xu hướng dùng ai theo ngày trong 7 ngày/i,
      }),
    ).toBeInTheDocument();

    const organizationTable = screen.getByRole('table', {
      name: /tổ chức dùng ai nhiều nhất/i,
    });
    expect(organizationTable.textContent).toContain('Alpha');
    expect(organizationTable.textContent).toContain('7');
    const trendTable = screen.getByRole('table', {
      name: /xu hướng dùng ai theo ngày/i,
    });
    expect(trendTable.textContent).toContain('01-12');
    expect(trendTable.textContent).toContain('5');
  });

  it('keeps the full organization name in the data, not a pre-cut label', () => {
    const legalName =
      'Công ty Cổ phần Thương mại Dịch vụ Xuất Nhập Khẩu Tổng hợp Perf Test Rất Dài';
    const rolled = rollUpByOrganization([
      usage('org-a', legalName, 'm', 3),
      usage('org-b', 'Cold Start Test', 'm', 2),
    ]);

    // Vertical columns put the name under the bar, where it wraps over a few
    // lines instead of being trimmed to fit an axis width.
    expect(rolled[0].organizationName).toBe(legalName);
    expect(rolled[1].organizationName).toBe('Cold Start Test');
  });

  it('labels the columns with a compact name while keeping the full one', () => {
    const legalName = 'Công ty TNHH Giải pháp Công nợ An Tâm Chi nhánh Hà Nội';
    const rolled = rollUpByOrganization([usage('org-a', legalName, 'm', 3)]);

    // The column stub is short enough for six names side by side…
    expect(rolled[0].columnLabel.length).toBeLessThanOrEqual(19);
    expect(rolled[0].columnLabel).toMatch(/…$/);
    // …while the tooltip and sr-only table still get the whole legal name.
    expect(rolled[0].organizationName).toBe(legalName);
  });

  it('plots trend points as dots so a one-day range is still visible', () => {
    render(
      <AdminUsageCharts
        topOrganizations={[]}
        trend={[{ date: '2026-12-01', requestCount: 3, totalTokens: 300 }]}
      />,
    );

    // A single point on a dot-less line chart draws one horizontal rule and
    // looks like a rendering bug; the marker makes the single day legible.
    expect(
      screen.getByTestId('admin-trend-single-point-marker'),
    ).toBeInTheDocument();
  });
});
