import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailDraftPreview } from './email-draft-preview';

const bodyHtml =
  '<p>Kính gửi ABC, còn lại 1.000.000 VND.</p><script>alert(1)</script>';

describe('EmailDraftPreview', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('renders the subject and recipient', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );
    expect(screen.getByText('Nhắc thanh toán')).toBeInTheDocument();
    expect(screen.getByText('Gửi tới ap@abc.vn')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Xem trước' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Xem mã' })).toBeInTheDocument();
  });

  it('presents the message as an email addressed to its recipient', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );

    expect(screen.getByText('Email nhắc thanh toán')).toBeInTheDocument();
    expect(screen.getByText('Gửi tới ap@abc.vn')).toBeInTheDocument();
    expect(screen.getByText('Nhắc thanh toán')).toBeInTheDocument();
  });

  it('uses a quiet paper surface for the rendered email', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );

    expect(screen.queryByText('Đến')).not.toBeInTheDocument();
    expect(screen.getByTestId('email-preview-surface')).toHaveClass(
      'bg-white',
      'shadow-card',
    );
  });

  it('keeps the subject and recipient in the compact email preview', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
        compact
      />,
    );

    expect(screen.getByText('Nhắc thanh toán')).toBeInTheDocument();
    expect(screen.getByText('Gửi tới ap@abc.vn')).toBeInTheDocument();
    expect(screen.queryByText('Đến')).not.toBeInTheDocument();
  });

  it('renders the HTML body inside a sandboxed iframe by default', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );
    const iframe = screen.getByTitle('Xem trước email') as HTMLIFrameElement;
    expect(iframe).toBeInTheDocument();
    expect(iframe.getAttribute('sandbox')).toBe('');
    expect(iframe.srcdoc).toContain('<style>');
    expect(iframe.srcdoc).toContain("default-src 'none'");
    expect(iframe.srcdoc).toContain(bodyHtml);
  });

  it('switches to escaped HTML-code view and back', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Xem mã' }));

    expect(screen.queryByTitle('Xem trước email')).not.toBeInTheDocument();
    expect(screen.getByText(/<p>Kính gửi ABC/).textContent).toBe(
      '<p>Kính gửi ABC, còn lại 1.000.000 VND.</p>\n<script>alert(1)</script>',
    );

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Xem trước' }));
    expect(screen.getByTitle('Xem trước email')).toBeInTheDocument();
  });

  it('breaks <br> tags onto their own lines so the code tab reads as a document', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml="Kính gửi,<br />Trân trọng,<br />Ban Kế toán"
      />,
    );

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Xem mã' }));

    expect(screen.getByText(/Kính gửi/).textContent).toBe(
      'Kính gửi,\nTrân trọng,\nBan Kế toán',
    );
  });

  it('copies the HTML source to the clipboard', () => {
    render(
      <EmailDraftPreview
        subject="Nhắc thanh toán"
        recipientEmail="ap@abc.vn"
        bodyHtml={bodyHtml}
      />,
    );

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Xem mã' }));
    fireEvent.click(screen.getByRole('button', { name: /sao chép/i }));

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(bodyHtml);
  });
});
