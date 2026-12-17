import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AiUsageAggregateItem } from '../api/admin-api';
import {
  AdminUsageCharts,
  MAX_ORGANIZATION_BARS,
  rollUpByOrganization,
  toAxisLabel,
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
        axisLabel: 'Alpha',
        requestCount: 7,
      },
      {
        organizationId: 'org-b',
        organizationName: 'Beta',
        axisLabel: 'Beta',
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

  it('keeps the full organization name for the horizontal axis', () => {
    const legalName =
      'Công ty Cổ phần Thương mại Dịch vụ Xuất Nhập Khẩu Tổng hợp Perf Test Rất Dài';
    const rolled = rollUpByOrganization([
      usage('org-a', legalName, 'm', 3),
      usage('org-b', 'Cold Start Test', 'm', 2),
    ]);

    // Bars run horizontally so the name sits on the vertical axis, which has
    // room for it. Abbreviating would drop the tail that distinguishes two
    // similarly-named companies.
    expect(rolled[0].organizationName).toBe(legalName);
    expect(rolled[1].organizationName).toBe('Cold Start Test');
  });

  it('trims a very long legal name so it fits the axis without losing the tail', () => {
    const legalName =
      'Công ty Cổ phần Thương mại Dịch vụ Xuất Nhập Khẩu Tổng hợp Perf Test Rất Dài';

    const label = toAxisLabel(legalName);

    expect(label.length).toBeLessThanOrEqual(26);
    expect(label).toContain('…');
    // The distinguishing tail survives, so two similar names stay tellable apart.
    expect(label.endsWith('Test Rất Dài')).toBe(true);
    expect(toAxisLabel('Cold Start Test')).toBe('Cold Start Test');
  });

  it('cuts long names at a word boundary instead of mid-word', () => {
    // The old fixed-character cut produced "Công ty TNHH …ng ạn An Tâm",
    // which reads as garbage rather than as a shortened company name.
    const legalName = 'Công ty TNHH Giải pháp Công nợ An Tâm Chi nhánh Hà Nội';
    const label = toAxisLabel(legalName);
    const [head, tail] = label.split('…');

    expect(label.length).toBeLessThanOrEqual(26);
    // Both halves are whole words of the original, not mid-word slices.
    expect(legalName.startsWith(head)).toBe(true);
    expect(legalName[head.length]).toBe(' ');
    expect(legalName.endsWith(tail)).toBe(true);
    expect(legalName[legalName.length - tail.length - 1]).toBe(' ');
  });

  it('keeps both ends of the demo organization name on word boundaries', () => {
    // The previous cut produced "Công ty TNHH…ng ạn An Tâm" for the seeded
    // organization: the tail was sliced mid-word because the last words did
    // not fit the fixed tail budget.
    const legalName = 'Công ty TNHH Giải pháp Công nợ An Tâm';
    const label = toAxisLabel(legalName);
    const [head, tail] = label.split('…');

    expect(label.length).toBeLessThanOrEqual(26);
    expect(legalName.startsWith(head)).toBe(true);
    expect(legalName[head.length]).toBe(' ');
    expect(legalName.endsWith(tail)).toBe(true);
    expect(legalName[legalName.length - tail.length - 1]).toBe(' ');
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
