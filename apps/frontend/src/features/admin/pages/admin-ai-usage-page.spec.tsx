import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as adminApi from '../api/admin-api';
import { AdminAiUsagePage } from './admin-ai-usage-page';

vi.mock('../api/admin-api');

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AdminAiUsagePage />
    </QueryClientProvider>,
  );
}

describe('AdminAiUsagePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches and displays the breakdown after submitting a date range', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({
      items: [
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gpt-5.5',
          requestCount: 42,
          totalTokens: 1000,
          errorCount: 0,
        },
      ],
    });

    renderPage();

    fireEvent.change(screen.getByLabelText(/từ ngày/i), {
      target: { value: '2026-08-01' },
    });
    fireEvent.change(screen.getByLabelText(/đến ngày/i), {
      target: { value: '2026-08-07' },
    });
    fireEvent.click(screen.getByRole('button', { name: /xem/i }));

    await waitFor(() =>
      expect(adminApi.getAiUsage).toHaveBeenCalledWith(
        '2026-08-01',
        '2026-08-07',
      ),
    );
    expect(await screen.findByText('Acme')).toBeInTheDocument();
    // Scoped to the table: the summary card above also shows the token total.
    expect(
      within(screen.getByTestId('admin-ai-usage-table')).getByText('1.000'),
    ).toBeInTheDocument();
  });

  it('collapses the header on small screens so all five metrics stay reachable', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({
      items: [
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gpt-5.5',
          requestCount: 42,
          totalTokens: 1000,
          errorCount: 3,
        },
      ],
    });

    renderPage();
    fireEvent.change(screen.getByLabelText(/từ ngày/i), {
      target: { value: '2026-08-01' },
    });
    fireEvent.change(screen.getByLabelText(/đến ngày/i), {
      target: { value: '2026-08-07' },
    });
    fireEvent.click(screen.getByRole('button', { name: /xem/i }));

    expect(await screen.findByText('Acme')).toBeInTheDocument();

    const [headerRow, dataRow] = within(
      screen.getByTestId('admin-ai-usage-table'),
    ).getAllByRole('row');
    expect(headerRow.parentElement).toHaveClass('max-lg:hidden');
    expect(dataRow).toHaveClass('max-lg:grid');
    // Model and the three counters fold into the row instead of scrolling off.
    expect(dataRow.textContent).toContain('gpt-5.5');
    expect(dataRow.textContent).toContain('42');
    expect(dataRow.textContent).toContain('1.000');
    expect(dataRow.textContent).toContain('3');
  });

  it('shows named date fields', () => {
    renderPage();

    expect(screen.getByLabelText(/từ ngày/i)).toHaveAttribute('name', 'from');
    expect(screen.getByLabelText(/đến ngày/i)).toHaveAttribute('name', 'to');
    expect(
      screen.getByRole('form', { name: /lọc mức sử dụng/i }),
    ).toBeInTheDocument();
  });

  it('loads the last 7 days on first paint so the table is never a dead empty state', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });

    renderPage();

    // No interaction: the operator lands on data, not on a dead "no data" table.
    await waitFor(() => expect(adminApi.getAiUsage).toHaveBeenCalledTimes(1));

    const [from, to] = vi.mocked(adminApi.getAiUsage).mock.calls[0];
    // Local calendar days, not UTC: `toISOString()` would read as yesterday
    // for an operator east of Greenwich before 07:00 local.
    const today = new Date();
    const todayValue = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, '0')}-${`${today.getDate()}`.padStart(2, '0')}`;
    expect(to).toBe(todayValue);
    // The API counts both ends of the range, so seven days back is six days of
    // subtraction — seven would have asked for eight calendar dates.
    const sixDaysAgo = new Date(today);
    sixDaysAgo.setDate(sixDaysAgo.getDate() - 6);
    expect(from).toBe(
      `${sixDaysAgo.getFullYear()}-${`${sixDaysAgo.getMonth() + 1}`.padStart(2, '0')}-${`${sixDaysAgo.getDate()}`.padStart(2, '0')}`,
    );
    // The inputs are pre-filled with the range actually being queried.
    expect(screen.getByLabelText(/từ ngày/i)).toHaveValue(from);
    expect(screen.getByLabelText(/đến ngày/i)).toHaveValue(to);
  });

  it('still shows an empty state when the selected range genuinely has no rows', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });

    renderPage();

    expect(
      await screen.findByText(/chưa có dữ liệu sử dụng/i),
    ).toBeInTheDocument();

    // Same icon-and-box treatment as the other admin lists, not a bare line
    // under an empty table header.
    expect(
      screen.getByTestId('empty-state').closest('[data-slot="card"]'),
    ).not.toBeNull();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('gives the filter bar the same lifted card treatment as the enterprise app', () => {
    renderPage();

    // Keep the filter surface quiet so the result table owns the visual lift.
    expect(
      screen.getByRole('form', { name: /lọc mức sử dụng/i }),
    ).not.toHaveClass('shadow-sm');
    expect(screen.getByTestId('admin-ai-usage-table')).toHaveClass(
      'shadow-card',
      'animate-fade-up',
    );
  });

  it('uses the ai header tone so the page is distinguishable at a glance', () => {
    renderPage();

    // Every admin page used `info`, which flattened the whole portal into one
    // visual register. AI usage now gets its own tone rather than aliasing the
    // brand green that the landing page uses.
    expect(screen.getByTestId('header-icon')).toHaveClass('text-info-strong');
    expect(screen.getByTestId('header-icon')).toHaveClass('bg-info/15');
  });

  it('announces a failed query with a next step', async () => {
    vi.mocked(adminApi.getAiUsage).mockRejectedValue(new Error('network'));

    renderPage();
    fireEvent.change(screen.getByLabelText(/từ ngày/i), {
      target: { value: '2026-08-01' },
    });
    fireEvent.change(screen.getByLabelText(/đến ngày/i), {
      target: { value: '2026-08-07' },
    });
    fireEvent.click(screen.getByRole('button', { name: /xem/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /không thể tải dữ liệu sử dụng/i,
    );
  });

  it('summarizes calls, tokens and errors above the breakdown table', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({
      items: [
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gpt-5.5',
          requestCount: 42,
          totalTokens: 1000,
          errorCount: 3,
        },
        {
          organizationId: 'org-2',
          organizationName: 'Beta',
          model: 'gpt-5.5',
          requestCount: 8,
          totalTokens: 500,
          errorCount: 1,
        },
      ],
    });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /xem/i }));

    const summary = await screen.findByTestId('admin-ai-usage-summary');
    // Totals across every row, not the first one: 42+8 calls, 1000+500 tokens.
    expect(within(summary).getByText('50')).toBeInTheDocument();
    expect(within(summary).getByText('1.500')).toBeInTheDocument();
    expect(within(summary).getByText('4')).toBeInTheDocument();
  });

  it('charts the trend for the selected range so the page is not table-only', async () => {
    vi.mocked(adminApi.getAiUsage).mockResolvedValue({ items: [] });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({
      items: [{ date: '2026-08-01', requestCount: 3, totalTokens: 120 }],
    });

    renderPage();

    await waitFor(() =>
      expect(adminApi.getAiUsageTrend).toHaveBeenCalledTimes(1),
    );
    const [from, to] = vi.mocked(adminApi.getAiUsageTrend).mock.calls[0];
    expect(adminApi.getAiUsage).toHaveBeenCalledWith(from, to);
    expect(
      await screen.findByRole('img', {
        name: /xu hướng dùng ai theo ngày/i,
      }),
    ).toBeInTheDocument();
  });

  it('prints an organization name once across its model rows', async () => {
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
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gemini-flash',
          requestCount: 5,
          totalTokens: 200,
          errorCount: 0,
        },
      ],
    });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /xem/i }));

    // Four rows of the same legal name pushed the model column out of
    // reading range; the name belongs to the group, not to every row.
    const table = await screen.findByTestId('admin-ai-usage-table');
    expect(within(table).getAllByText('Acme')).toHaveLength(1);
    // Each model renders twice (folded mobile line + desktop column).
    expect(within(table).getAllByText('gpt-5.5').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('gemini-flash').length).toBeGreaterThan(
      0,
    );
  });

  it('breaks the range down by model so heavy models are visible', async () => {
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
        {
          organizationId: 'org-2',
          organizationName: 'Beta',
          model: 'gpt-5.5',
          requestCount: 6,
          totalTokens: 300,
          errorCount: 1,
        },
        {
          organizationId: 'org-1',
          organizationName: 'Acme',
          model: 'gemini-flash',
          requestCount: 2,
          totalTokens: 50,
          errorCount: 0,
        },
      ],
    });
    vi.mocked(adminApi.getAiUsageTrend).mockResolvedValue({ items: [] });

    renderPage();

    const byModel = await screen.findByTestId('admin-ai-usage-by-model');
    // Rows are model aggregates, heaviest first: gpt-5.5 has 10 calls.
    const rows = within(byModel).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('gpt-5.5');
    expect(rows[1]).toHaveTextContent('10');
    expect(rows[1]).toHaveTextContent('400');
    expect(rows[2]).toHaveTextContent('gemini-flash');
  });

  it('does not claim there is no usage when the request failed', async () => {
    vi.mocked(adminApi.getAiUsage).mockRejectedValue(new Error('network'));

    renderPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByTestId('admin-ai-usage-table'),
    ).not.toBeInTheDocument();
  });
});
