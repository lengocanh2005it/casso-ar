import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as draftsApi from '../api/copilot-drafts-api';
import type { CopilotDraft } from '../types';
import { DraftEditDialog } from './draft-edit-dialog';

const DRAFT: CopilotDraft = {
  id: 'draft-1',
  receivableId: 'rec-1',
  recipientEmail: 'ap@abc.vn',
  subject: '',
  bodyHtml: '',
  tone: null,
  language: null,
  status: 'DRAFTED',
  pendingActionId: null,
  createdAt: '2026-08-21T10:00:00Z',
};

function renderDialog(draft: CopilotDraft = DRAFT) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <DraftEditDialog draft={draft} open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('DraftEditDialog', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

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

  it('shows a diff for a regeneration and keeps the current version on request (#544)', async () => {
    const regenerate = vi
      .spyOn(draftsApi, 'regenerateCopilotDraft')
      .mockResolvedValue({
        subject: 'Nhắc thanh toán HD-9',
        bodyHtml:
          '<p>Kính gửi Anh/Chị, khoản nợ 7.000.000 VNĐ đến hạn 20/12/2026.</p>',
        tone: 'POLITE',
        language: 'VI',
      } as never);
    renderDialog({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
    });

    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Lịch sự' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );

    await waitFor(() =>
      expect(regenerate).toHaveBeenCalledWith(
        'draft-1',
        expect.objectContaining({ tone: 'POLITE' }),
      ),
    );
    expect(
      await screen.findByRole('button', { name: 'Dùng bản mới' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Trước')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Giữ bản hiện tại' }));

    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Nhắc thanh toán');
    expect(
      screen.getByRole('textbox', { name: 'Nội dung email' }),
    ).toHaveProperty('innerHTML', '<p>Trả nợ đi.</p>');
  });

  it('applies the regeneration to the editor and saves with its tone/language (#544)', async () => {
    vi.spyOn(draftsApi, 'regenerateCopilotDraft').mockResolvedValue({
      subject: 'Payment reminder HD-9',
      bodyHtml: '<p>Please pay 7,000,000 VND by 20/12/2026.</p>',
      tone: 'FIRM',
      language: 'EN',
    } as never);
    const updateDraft = vi
      .spyOn(draftsApi, 'updateCopilotDraft')
      .mockResolvedValue(DRAFT);
    renderDialog({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
    });

    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Cương quyết' }));
    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Ngôn ngữ nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Tiếng Anh' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Dùng bản mới' }),
    );

    expect(screen.getByLabelText('Tiêu đề')).toHaveValue(
      'Payment reminder HD-9',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(updateDraft).toHaveBeenCalledWith(
        'draft-1',
        expect.objectContaining({
          subject: 'Payment reminder HD-9',
          tone: 'FIRM',
          language: 'EN',
        }),
      ),
    );
  });

  it('does not label a manually edited draft with the applied proposal choice (#544)', async () => {
    vi.spyOn(draftsApi, 'regenerateCopilotDraft').mockResolvedValue({
      subject: 'Payment reminder HD-9',
      bodyHtml: '<p>Please pay 7,000,000 VND by 20/12/2026.</p>',
      tone: 'FIRM',
      language: 'EN',
    } as never);
    const updateDraft = vi
      .spyOn(draftsApi, 'updateCopilotDraft')
      .mockResolvedValue(DRAFT);
    renderDialog({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Dùng bản mới' }),
    );
    fireEvent.change(screen.getByLabelText('Tiêu đề'), {
      target: { value: 'Tiêu đề sửa tay' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(updateDraft).toHaveBeenCalledTimes(1));
    const payload = updateDraft.mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('tone');
    expect(payload).not.toHaveProperty('language');
  });

  it('restores the applied proposal choice when keeping current after a second regeneration (#544)', async () => {
    const regenerate = vi
      .spyOn(draftsApi, 'regenerateCopilotDraft')
      .mockResolvedValueOnce({
        subject: 'Payment reminder HD-9',
        bodyHtml: '<p>Please pay 7,000,000 VND by 20/12/2026.</p>',
        tone: 'FIRM',
        language: 'EN',
      } as never)
      .mockResolvedValueOnce({
        subject: 'Nhắc lại HD-9',
        bodyHtml: '<p>Thanh toán 7.000.000 VNĐ trước 20/12/2026.</p>',
        tone: 'POLITE',
        language: 'VI',
      } as never);
    const updateDraft = vi
      .spyOn(draftsApi, 'updateCopilotDraft')
      .mockResolvedValue(DRAFT);
    renderDialog({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
    });

    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Giọng điệu nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Cương quyết' }));
    fireEvent.click(
      await screen.findByRole('combobox', { name: 'Ngôn ngữ nháp' }),
    );
    fireEvent.click(screen.getByRole('option', { name: 'Tiếng Anh' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Dùng bản mới' }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Giữ bản hiện tại' }),
    );

    expect(screen.getByLabelText('Tiêu đề')).toHaveValue(
      'Payment reminder HD-9',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(updateDraft).toHaveBeenCalledWith(
        'draft-1',
        expect.objectContaining({
          subject: 'Payment reminder HD-9',
          tone: 'FIRM',
          language: 'EN',
        }),
      ),
    );
    expect(regenerate).toHaveBeenCalledTimes(2);
  });

  it('announces when the regeneration does not change the content (#544)', async () => {
    vi.spyOn(draftsApi, 'regenerateCopilotDraft').mockResolvedValue({
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
      tone: null,
      language: null,
    } as never);
    renderDialog({
      ...DRAFT,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Trả nợ đi.</p>',
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo lại với lựa chọn này' }),
    );

    expect(await screen.findByText(/Nội dung không đổi/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Dùng bản mới' }),
    ).not.toBeInTheDocument();
  });
});
