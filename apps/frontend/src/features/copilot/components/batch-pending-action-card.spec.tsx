import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as draftsApi from '../api/copilot-drafts-api';
import type { CopilotPendingAction } from '../types';
import {
  BatchPendingActionCard,
  type BatchPendingActionItem,
} from './batch-pending-action-card';

function buildAction(
  overrides: Partial<CopilotPendingAction> = {},
): CopilotPendingAction {
  return {
    id: 'action-1',
    actionType: 'SEND_REMINDER_EMAIL',
    status: 'PENDING',
    payload: {
      draftId: 'draft-1',
      receivableId: 'rec-1',
      customerName: 'Công ty Alpha',
      invoiceNumber: 'HD-001',
      remainingAmount: 30_000_000,
      dueDate: '2026-07-20T00:00:00.000Z',
    },
    receivableLabel: 'HD-001 — Công ty Alpha',
    createdAt: '2026-12-13T10:00:00.000Z',
    resolvedAt: null,
    ...overrides,
  };
}

const ITEMS: BatchPendingActionItem[] = [
  {
    action: buildAction(),
    draft: {
      draftId: 'draft-1',
      receivableId: 'rec-1',
      recipientEmail: 'ap@alpha.vn',
      subject: 'Nhắc thanh toán hóa đơn HD-001',
      bodyHtml: '<p>Kính gửi Công ty Alpha</p>',
      tone: null,
      language: null,
    },
  },
  {
    action: buildAction({
      id: 'action-2',
      payload: {
        draftId: 'draft-2',
        receivableId: 'rec-2',
        customerName: 'Công ty Beta',
        invoiceNumber: 'HD-002',
        remainingAmount: 5_000_000,
        dueDate: '2026-08-10T00:00:00.000Z',
      },
      receivableLabel: 'HD-002 — Công ty Beta',
    }),
    draft: {
      draftId: 'draft-2',
      receivableId: 'rec-2',
      recipientEmail: 'ap@beta.vn',
      subject: 'Nhắc thanh toán hóa đơn HD-002',
      bodyHtml: '<p>Kính gửi Công ty Beta</p>',
      tone: null,
      language: null,
    },
  },
];

function renderCard(
  props: Partial<{
    items: BatchPendingActionItem[];
    busy: boolean;
    errors: Record<string, string>;
    onConfirm: (actionIds: string[]) => void;
    onCancelRemaining: () => void;
  }> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <BatchPendingActionCard
        items={props.items ?? ITEMS}
        busy={props.busy ?? false}
        errors={props.errors}
        onConfirm={props.onConfirm ?? vi.fn()}
        onCancelRemaining={props.onCancelRemaining ?? vi.fn()}
      />
    </QueryClientProvider>,
  );
}

describe('BatchPendingActionCard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows customer, invoice, amount, due date, recipient and preview for each draft', () => {
    renderCard();

    expect(screen.getByText('Công ty Alpha')).toBeInTheDocument();
    expect(screen.getByText('HD-001')).toBeInTheDocument();
    expect(screen.getByText(/30\.000\.000/)).toBeInTheDocument();
    expect(screen.getByText(/20\/07\/2026|20\/7\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/ap@alpha\.vn/)).toBeInTheDocument();
    expect(
      screen.getByText('Nhắc thanh toán hóa đơn HD-001'),
    ).toBeInTheDocument();
    expect(screen.getByText('Công ty Beta')).toBeInTheDocument();
  });

  it('confirms only the selected items', () => {
    const onConfirm = vi.fn();
    renderCard({ onConfirm });

    const alphaCheckbox = screen.getByRole('checkbox', {
      name: /Công ty Alpha|HD-001/,
    });
    fireEvent.click(alphaCheckbox);
    fireEvent.click(
      screen.getByRole('button', { name: /Xác nhận gửi đã chọn \(1\)/ }),
    );

    expect(onConfirm).toHaveBeenCalledWith(['action-2']);
  });

  it('saves an edited subject and body through the draft update API', async () => {
    const updateSpy = vi
      .spyOn(draftsApi, 'updateCopilotDraft')
      .mockResolvedValue({} as never);
    renderCard();

    fireEvent.click(screen.getAllByRole('button', { name: 'Sửa bản nháp' })[0]);
    const subjectInput = screen.getByLabelText('Tiêu đề');
    fireEvent.change(subjectInput, {
      target: { value: 'Nhắc thanh toán HD-001 (đã sửa)' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalled());
    expect(updateSpy).toHaveBeenCalledWith(
      'draft-1',
      expect.objectContaining({
        subject: 'Nhắc thanh toán HD-001 (đã sửa)',
        bodyHtml: expect.stringContaining('Công ty Alpha'),
      }),
    );
  });

  it('shows the per-item failure reason returned by batch confirm', () => {
    renderCard({
      errors: { 'action-2': 'Đề xuất gửi email đã hết hạn.' },
    });

    const betaRow = screen.getByText('Công ty Beta').closest('li');
    expect(betaRow).not.toBeNull();
    expect(
      within(betaRow as HTMLElement).getByText('Đề xuất gửi email đã hết hạn.'),
    ).toBeInTheDocument();
  });
});
