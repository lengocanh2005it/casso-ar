import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { hoverTooltip } from '@/test/tooltip';
import type { ReminderExecution } from '../types';
import { ExecutionsTable } from './executions-table';

describe('ExecutionsTable', () => {
  it('shows the execution invoice and customer without internal ids', () => {
    const execution: ReminderExecution = {
      id: 'execution-1',
      receivableId: 'receivable-1',
      reminderRuleId: null,
      status: 'SENT',
      sentAt: '2026-08-20T08:00:00Z',
      skipReason: null,
      providerMessageId: null,
      invoiceNumber: 'INV-2026-001',
      customerName: 'Công ty An Phát',
    };

    render(<ExecutionsTable executions={[execution]} />);

    expect(
      screen.getByText('INV-2026-001 — Công ty An Phát'),
    ).toBeInTheDocument();
    // The internal receivable UUID is not actionable for business users —
    // the invoice number above already identifies the receivable.
    expect(screen.queryByText(/Mã kỹ thuật:/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Sao chép mã/ }),
    ).not.toBeInTheDocument();
  });

  it('uses a safe Vietnamese fallback for an unknown status', () => {
    const execution: ReminderExecution = {
      id: 'execution-unknown',
      receivableId: 'receivable-unknown',
      reminderRuleId: null,
      status: 'FUTURE_STATUS' as ReminderExecution['status'],
      sentAt: null,
      skipReason: null,
      providerMessageId: null,
      invoiceNumber: null,
      customerName: null,
    };

    render(<ExecutionsTable executions={[execution]} />);

    expect(screen.getByText('Trạng thái khác')).toBeInTheDocument();
    expect(screen.queryByText('FUTURE_STATUS')).not.toBeInTheDocument();
  });

  it('stacks each execution into a card on phones instead of squeezing columns', () => {
    const execution: ReminderExecution = {
      id: 'execution-1',
      receivableId: 'receivable-1',
      reminderRuleId: null,
      status: 'SENT',
      sentAt: '2026-08-20T08:00:00Z',
      skipReason: null,
      providerMessageId: null,
      invoiceNumber: 'INV-2026-001',
      customerName: 'Công ty An Phát',
    };

    render(<ExecutionsTable executions={[execution]} />);

    // Same card pattern as the other list tables: below md the header row
    // hides and each row becomes a grid card, so nothing needs a sideways
    // swipe to reach the status badge (previously clipped off-screen).
    const rows = screen.getAllByRole('row');
    expect(rows[0].closest('thead')).toHaveClass('max-lg:hidden');
    expect(rows[1]).toHaveClass('max-lg:grid');
  });

  it('clips a long customer name so the row stays one line tall', async () => {
    const longName = `Công ty TNHH Công nghệ ${'X'.repeat(200)}`;
    const execution: ReminderExecution = {
      id: 'execution-long',
      receivableId: 'receivable-long',
      reminderRuleId: null,
      status: 'SENT',
      sentAt: '2026-08-20T08:00:00Z',
      skipReason: null,
      providerMessageId: null,
      invoiceNumber: 'PERF-2026-009999',
      customerName: longName,
    };

    render(<ExecutionsTable executions={[execution]} />);

    const label = screen.getByText(`PERF-2026-009999 — ${longName}`);
    expect(label).toHaveClass('block', 'truncate');
    await expect(hoverTooltip(label)).resolves.toBe(
      `PERF-2026-009999 — ${longName}`,
    );
  });
});
