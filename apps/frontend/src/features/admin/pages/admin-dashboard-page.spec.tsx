import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminApi from '../api/admin-api';
import { AdminDashboardPage } from './admin-dashboard-page';

vi.mock('../api/admin-api');

function mockOrganizationStatus() {
  vi.mocked(adminApi.getOrganizationSummary).mockResolvedValue({
    total: 3,
    statusCounts: {
      ACTIVE: 2,
      LOCKED: 0,
      PENDING_REVIEW: 1,
      REJECTED: 0,
    },
  });
}

function renderPage(element: ReactElement = <AdminDashboardPage />) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{element}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AdminDashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders chart titles after fetching usage data', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();

    await waitFor(
      () =>
        expect(
          screen.getByText(/tổ chức dùng ai nhiều nhất/i),
        ).toBeInTheDocument(),
      { timeout: 5_000 },
    );
    await waitFor(() =>
      expect(screen.getByText(/xu hướng dùng ai/i)).toBeInTheDocument(),
    );
  });

  it('uses semantic headings, org summary cards, and explains empty chart states', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();

    expect(
      await screen.findByRole('heading', { name: /tổng quan/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('header-icon')).toBeInTheDocument();
    expect(await screen.findByText('3')).toBeInTheDocument();
    expect(screen.getByText('Tổng số tổ chức')).toBeInTheDocument();
    expect(screen.getAllByText(/chưa có dữ liệu sử dụng/i)).toHaveLength(2);
  });

  it('announces a failed dashboard load and offers retry', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockRejectedValue(new Error('network'));
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();

    // The recent-organizations card fails independently and has its own
    // alert, so target the usage failure by its message.
    expect(
      await screen.findByText(/không thể tải dữ liệu sử dụng AI/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });

  it('deduplicates identical dashboard requests across mounted consumers', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AdminDashboardPage />
          <AdminDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findAllByRole('heading', { name: /tổng quan/i }),
    ).toHaveLength(2);
    expect(adminApi.getAiUsage).toHaveBeenCalledTimes(1);
    expect(adminApi.getAiUsageTrend).toHaveBeenCalledTimes(1);
  });

  it('gives the charts a taller frame on wide screens so the dashboard does not read half-empty', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({
      items: [
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gpt-5.5',
          requestCount: 4,
          totalTokens: 100,
          errorCount: 0,
        },
      ],
    });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({
      items: [{ date: '2026-08-01', requestCount: 1, totalTokens: 10 }],
    });

    renderPage();

    const chart = await screen.findByRole('img', {
      name: /tổ chức dùng ai nhiều nhất/i,
    });
    // h-64 fixed the plot at 256px under a full-height card, leaving the
    // lower half of the page empty on a 1440px screen.
    expect(chart.parentElement).toHaveClass('h-72', 'xl:h-80');
    expect(chart.parentElement).not.toHaveClass('h-64');
  });

  it('lists the newest organizations under the charts instead of leaving the page half-empty', async () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.listOrganizations).mockResolvedValue({
      items: [
        {
          id: 'org-1',
          name: 'Công ty An Tâm',
          status: 'ACTIVE',
          createdAt: '2026-08-01T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 5,
    });

    renderPage();

    expect(await screen.findByText('Công ty An Tâm')).toBeInTheDocument();
    expect(adminApi.listOrganizations).toHaveBeenCalledWith(1, 5, 'ALL');
  });

  it('uses the brand header tone so the landing page reads as primary', () => {
    mockOrganizationStatus();
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();

    // The enterprise app marks its landing page `brand`; the admin overview
    // is the same idea and should not read as a secondary list screen.
    expect(screen.getByTestId('header-icon')).toHaveClass('text-primary');
  });
});
