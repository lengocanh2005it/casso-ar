import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as draftsApi from '../api/copilot-drafts-api';
import type { CopilotDraft } from '../types';
import { DraftEditDialog } from './draft-edit-dialog';

const DRAFT: CopilotDraft = {
  id: 'draft-1',
  receivableId: 'rec-1',
  recipientEmail: 'ap@abc.vn',
  subject: '',
  bodyHtml: '',
  status: 'DRAFTED',
  pendingActionId: null,
  createdAt: '2026-08-21T10:00:00Z',
};

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <DraftEditDialog draft={DRAFT} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('DraftEditDialog', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('announces a validation failure as an alert without a second live region', () => {
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Vui lòng nhập tiêu đề trước khi lưu.');
    expect(alert).not.toHaveAttribute('aria-live');
  });

  it('does not accept an empty paragraph as email content', () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('Tiêu đề'), {
      target: { value: 'Nhắc thanh toán' },
    });
    const editor = screen.getByRole('textbox', { name: 'Nội dung email' });
    editor.innerHTML = '<p><br></p>';
    fireEvent.input(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vui lòng nhập nội dung email trước khi lưu.',
    );
  });

  it('provides a visual editor and saves its HTML output', async () => {
    vi.spyOn(draftsApi, 'updateCopilotDraft').mockResolvedValue({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p><strong>Nội dung mới</strong></p>',
    });
    const onOpenChange = vi.fn();
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    render(
      <QueryClientProvider
        client={
          new QueryClient({
            defaultOptions: { queries: { retry: false } },
          })
        }
      >
        <DraftEditDialog draft={DRAFT} open onOpenChange={onOpenChange} />
      </QueryClientProvider>,
    );

    expect(
      screen.getByRole('textbox', { name: 'Nội dung email' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'In đậm' }));
    expect(execCommand).toHaveBeenCalledWith('bold', false, undefined);

    fireEvent.change(screen.getByLabelText('Tiêu đề'), {
      target: { value: 'Nhắc thanh toán' },
    });
    const editor = screen.getByRole('textbox', { name: 'Nội dung email' });
    editor.innerHTML = '<p><strong>Nội dung mới</strong></p>';
    fireEvent.input(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() =>
      expect(draftsApi.updateCopilotDraft).toHaveBeenCalledWith('draft-1', {
        subject: 'Nhắc thanh toán',
        bodyHtml: '<p><strong>Nội dung mới</strong></p>',
      }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('allows safe web links and rejects unsupported link schemes', () => {
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });
    renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm liên kết' }));
    fireEvent.change(screen.getByLabelText('Địa chỉ liên kết'), {
      target: { value: 'https://example.com' },
    });
    const firstLinkButtons = screen.getAllByRole('button', {
      name: 'Thêm liên kết',
    });
    fireEvent.click(firstLinkButtons[firstLinkButtons.length - 1]);
    expect(execCommand).toHaveBeenCalledWith(
      'createLink',
      false,
      'https://example.com/',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Thêm liên kết' }));
    fireEvent.change(screen.getByLabelText('Địa chỉ liên kết'), {
      target: { value: 'javascript:alert(1)' },
    });
    const secondLinkButtons = screen.getAllByRole('button', {
      name: 'Thêm liên kết',
    });
    fireEvent.click(secondLinkButtons[secondLinkButtons.length - 1]);
    expect(execCommand).toHaveBeenCalledTimes(1);
  });

  it('inserts a link without submitting the email draft', async () => {
    const updateDraft = vi
      .spyOn(draftsApi, 'updateCopilotDraft')
      .mockResolvedValue(DRAFT);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn().mockReturnValue(true),
    });
    renderDialog();
    fireEvent.change(screen.getByLabelText('Tiêu đề'), {
      target: { value: 'Nhắc thanh toán' },
    });
    const editor = screen.getByRole('textbox', { name: 'Nội dung email' });
    editor.innerHTML = '<p>Xem thông tin thanh toán</p>';
    fireEvent.input(editor);

    fireEvent.click(screen.getByRole('button', { name: 'Thêm liên kết' }));
    fireEvent.change(screen.getByLabelText('Địa chỉ liên kết'), {
      target: { value: 'https://example.com' },
    });
    const linkButtons = screen.getAllByRole('button', {
      name: 'Thêm liên kết',
    });
    fireEvent.click(linkButtons[linkButtons.length - 1]);

    await waitFor(() => expect(document.execCommand).toHaveBeenCalled());
    expect(updateDraft).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(updateDraft).toHaveBeenCalledTimes(1));
  });
});
