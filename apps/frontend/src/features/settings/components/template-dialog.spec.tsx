import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EmailTemplate } from '@/lib/use-email-templates';
import { TemplateDialog } from './template-dialog';

vi.mock('../api/use-settings', () => ({
  useCreateTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteTemplateAttachment: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useUploadTemplateAttachment: () => ({ mutate: vi.fn(), isPending: false }),
}));

const template: EmailTemplate = {
  id: 'template-1',
  name: 'Nhắc thanh toán',
  subject: 'Nhắc hóa đơn {{invoiceNumber}}',
  bodyHtml: '<p>Chào {{customerName}}</p>',
  reminderStage: null,
  isDefault: false,
  createdAt: '2026-08-01',
  updatedAt: '2026-08-01',
  attachments: [],
};

describe('TemplateDialog', () => {
  it('uses a localized attachment picker action', () => {
    render(<TemplateDialog template={template} open onOpenChange={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Chọn tệp gửi kèm' }),
    ).toBeInTheDocument();
  });

  it('keeps the mobile editor and preview in content-sized rows', () => {
    render(<TemplateDialog template={template} open onOpenChange={vi.fn()} />);

    const editor = screen.getByRole('region', {
      name: 'Thông tin và nội dung email',
    });
    expect(editor.parentElement?.className).toContain('auto-rows-max');
    expect(editor.parentElement?.className).toContain('lg:auto-rows-auto');
  });

  it('previews unsaved HTML and sample variables while editing', () => {
    render(<TemplateDialog template={null} open onOpenChange={vi.fn()} />);

    fireEvent.change(screen.getByRole('textbox', { name: /tiêu đề/i }), {
      target: { value: 'Nhắc hóa đơn {{invoiceNumber}}' },
    });
    const editor = screen.getByRole('textbox', { name: /nội dung/i });
    editor.innerHTML = '<p>Chào {{customerName}}</p>';
    fireEvent.input(editor);

    const preview = screen.getByTitle(
      'Bản xem trước nội dung email',
    ) as HTMLIFrameElement;
    expect(preview.getAttribute('srcdoc')).toContain(
      '<p>Chào ABC Company Ltd.</p>',
    );
    expect(screen.getByText('Nhắc hóa đơn INV-2026-0088')).toBeTruthy();
  });

  it('leaves unsupported variable names intact in the preview', () => {
    render(<TemplateDialog template={null} open onOpenChange={vi.fn()} />);

    const editor = screen.getByRole('textbox', { name: /nội dung/i });
    editor.innerHTML = '<p>{{constructor}}</p>';
    fireEvent.input(editor);

    const preview = screen.getByTitle(
      'Bản xem trước nội dung email',
    ) as HTMLIFrameElement;
    expect(preview.getAttribute('srcdoc')).toContain('<p>{{constructor}}</p>');
  });

  it('blocks network requests from the HTML preview', () => {
    render(<TemplateDialog template={null} open onOpenChange={vi.fn()} />);

    const preview = screen.getByTitle(
      'Bản xem trước nội dung email',
    ) as HTMLIFrameElement;
    expect(preview.getAttribute('srcdoc')).toContain(
      "default-src 'none'; img-src data:",
    );
  });

  it('keeps the draft when an attachment refetches the template', () => {
    const { rerender } = render(
      <TemplateDialog template={template} open onOpenChange={vi.fn()} />,
    );
    const body = screen.getByRole('textbox', { name: /nội dung/i });
    body.innerHTML = '<p>Bản nháp đang sửa</p>';
    fireEvent.input(body);

    rerender(
      <TemplateDialog
        template={{
          ...template,
          attachments: [
            {
              id: 'attachment-1',
              filename: 'brand.png',
              mimeType: 'image/png',
              sizeBytes: 1024,
              createdAt: '2026-08-01',
            },
          ],
        }}
        open
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('textbox', { name: /nội dung/i }),
    ).toHaveTextContent('Bản nháp đang sửa');
  });

  it('provides familiar formatting controls for business users', () => {
    render(<TemplateDialog template={template} open onOpenChange={vi.fn()} />);

    expect(screen.getByRole('toolbar')).toHaveAccessibleName(
      'Định dạng nội dung email',
    );
    expect(screen.getByRole('button', { name: 'In đậm' })).toBeInTheDocument();
    expect(screen.getByText('Soạn như email thông thường')).toBeInTheDocument();
  });

  it('shows the CID markup for an uploaded image', () => {
    render(
      <TemplateDialog
        template={{
          ...template,
          attachments: [
            {
              id: 'attachment-1',
              filename: 'brand.png',
              mimeType: 'image/png',
              sizeBytes: 1024,
              createdAt: '2026-08-01',
            },
          ],
        }}
        open
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByText('<img src="cid:brand.png" alt="" />')).toBeTruthy();
  });
});
