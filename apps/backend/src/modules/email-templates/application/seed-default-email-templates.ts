import { randomUUID } from 'node:crypto';
import { EmailTemplate } from '../domain/email-template';

interface DefaultTemplateDefinition {
  name: string;
  reminderStage: string;
  subject: string;
  bodyHtml: string;
}

// Gmail/Outlook strip <style> blocks and ignore most CSS, so the layout is
// table-based with inline styles only.
const ACCENT = '#0f7a4d';
const INK = '#0f172a';
const MUTED = '#64748b';
const BORDER = '#e2e8f0';
const SURFACE = '#f8fafc';

export function detailRow(
  label: string,
  value: string,
  emphasis = false,
): string {
  return (
    '<tr>' +
    `<td style="padding:11px 0;border-bottom:1px solid ${BORDER};color:${MUTED};font-size:14px;line-height:1.5;">${label}</td>` +
    `<td align="right" style="padding:11px 0;border-bottom:1px solid ${BORDER};color:${INK};font-size:${emphasis ? '17' : '14'}px;font-weight:${emphasis ? '700' : '600'};line-height:1.5;">${value}</td>` +
    '</tr>'
  );
}

// Email clients drop <style> blocks and inline CSS cannot express
// `:last-child`, so the card trims the final row's border itself: the last row
// used to draw a rule right above the card's own border.
export function detailCard(rows: string[]): string {
  const lastIndex = rows.length - 1;
  const trimmed = rows.map((row, index) =>
    index === lastIndex
      ? row.replaceAll(`border-bottom:1px solid ${BORDER};`, '')
      : row,
  );
  return (
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ' +
    `style="margin:0 0 26px;background:${SURFACE};border:1px solid ${BORDER};border-radius:10px;">` +
    '<tr><td style="padding:6px 22px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    trimmed.join('') +
    '</table>' +
    '</td></tr>' +
    '</table>'
  );
}

export function paragraph(html: string): string {
  return `<p style="margin:0 0 18px;color:${INK};font-size:15px;line-height:1.7;">${html}</p>`;
}

export function emailShell(content: string): string {
  return (
    // Inbox previews show the first text of the email, which used to be
    // "Kính gửi …". The hidden preheader puts the invoice, amount and due date
    // there instead; the zero-width filler stops the body from being appended
    // after it in the preview.
    `<div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">Hóa đơn {{invoiceNumber}} còn {{remainingAmount}}, hạn thanh toán {{dueDate}}.${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ' +
    'style="background:#f1f5f9;padding:28px 14px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ' +
    'style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;">' +
    '<tr><td style="padding:26px 32px 22px;border-bottom:1px solid ' +
    BORDER +
    ';">' +
    // Inline CID image, the same asset the auth emails embed: remote images are
    // blocked by default in most clients, an attachment is not.
    '<img src="cid:casso-ar-logo" alt="Casso AR" width="40" height="40" style="display:block;width:40px;height:40px;margin:0 0 14px;border-radius:8px;" />' +
    `<p style="margin:0 0 7px;color:${ACCENT};font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">Thông báo công nợ</p>` +
    `<h1 style="margin:0;color:${INK};font-size:21px;line-height:1.3;font-weight:700;">{{organizationName}}</h1>` +
    '</td></tr>' +
    `<tr><td style="padding:28px 32px;">${content}</td></tr>` +
    '<tr><td style="padding:20px 32px;background:' +
    SURFACE +
    `;border-top:1px solid ${BORDER};">` +
    `<p style="margin:0 0 6px;color:${MUTED};font-size:12px;line-height:1.6;">Email được gửi tự động bởi Casso AR cho {{organizationName}}.</p>` +
    '{{#if contactEmail}}' +
    `<p style="margin:0;color:${MUTED};font-size:12px;line-height:1.6;">Cần hỗ trợ? Liên hệ <a href="mailto:{{contactEmail}}" style="color:${ACCENT};text-decoration:underline;">{{contactEmail}}</a>.</p>` +
    '{{/if}}' +
    '</td></tr>' +
    '</table>' +
    '</td></tr>' +
    '</table>'
  );
}

export function greeting(): string {
  return paragraph('Kính gửi <strong>{{customerName}}</strong>,');
}

export function closing(): string {
  return paragraph('Trân trọng,<br/>{{organizationName}}');
}

// A reminder has to say where the money goes. The bank line comes from the
// organization's primary active bank connection (`{{bankAccount}}`), so no
// default template carries a real account number; without one, the block
// explains how to get the details instead of rendering empty rows.
export function paymentBlock(): string {
  return (
    '<table id="chuyen-khoan" role="presentation" width="100%" cellpadding="0" cellspacing="0" ' +
    `style="margin:0 0 26px;background:#eef7f1;border:1px solid #cfe7d9;border-radius:10px;">` +
    '<tr><td style="padding:16px 20px;">' +
    `<p style="margin:0 0 10px;color:${ACCENT};font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">Chuyển khoản thanh toán</p>` +
    '{{#if bankAccount}}' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    detailRow('Ngân hàng', '{{bankAccount}}') +
    detailRow('Chủ tài khoản', '{{bankAccountHolder}}') +
    detailRow('Nội dung', '{{invoiceNumber}}') +
    '</table>' +
    `<p style="margin:12px 0 0;color:${MUTED};font-size:12px;line-height:1.6;">Vui lòng ghi đúng nội dung chuyển khoản để hệ thống đối soát tự động.</p>` +
    '{{else}}' +
    `<p style="margin:0;color:${INK};font-size:14px;line-height:1.6;">Liên hệ bộ phận công nợ để nhận thông tin chuyển khoản cho hóa đơn này.</p>` +
    '{{/if}}' +
    '</td></tr>' +
    '</table>'
  );
}

export function urgencyNote(
  message: string,
  tone: 'warning' | 'danger',
  detail: string,
): string {
  const color = tone === 'danger' ? '#b91c1c' : '#b45309';
  const background = tone === 'danger' ? '#fef2f2' : '#fffbeb';
  // The headline alone repeated the sentence below it; `detail` carries the
  // concrete date or day count the customer actually needs.
  return `<p style="margin:0 0 18px;padding:10px 14px;background:${background};border-radius:8px;color:${color};font-size:14px;font-weight:600;line-height:1.5;">${message}${detail ? `<br/><span style="font-weight:400;">${detail}</span>` : ''}</p>`;
}

const DEFAULT_TEMPLATE_DEFINITIONS: DefaultTemplateDefinition[] = [
  {
    name: 'Nhắc trước hạn 3 ngày',
    reminderStage: 'Nhắc trước hạn 3 ngày',
    subject: 'Nhắc thanh toán hóa đơn {{invoiceNumber}}',
    bodyHtml: emailShell(
      greeting() +
        urgencyNote(
          'Sắp đến hạn thanh toán',
          'warning',
          'Hạn thanh toán: {{dueDate}}',
        ) +
        paragraph(
          'Hóa đơn <strong>{{invoiceNumber}}</strong> của Quý khách sắp đến hạn. ' +
            'Kính mong Quý khách sắp xếp thanh toán đúng hạn.',
        ) +
        detailCard([
          detailRow('Số hóa đơn', '{{invoiceNumber}}'),
          detailRow('Ngày đến hạn', '{{dueDate}}'),
          detailRow('Còn phải thu', '{{remainingAmount}}', true),
        ]) +
        paymentBlock() +
        closing(),
    ),
  },
  {
    name: 'Nhắc quá hạn 1 ngày',
    reminderStage: 'Nhắc quá hạn 1 ngày',
    subject: 'Hóa đơn {{invoiceNumber}} đã quá hạn thanh toán',
    bodyHtml: emailShell(
      greeting() +
        urgencyNote(
          'Đã quá hạn thanh toán',
          'danger',
          'Quá hạn {{daysOverdue}} ngày (hạn {{dueDate}})',
        ) +
        paragraph(
          'Hóa đơn <strong>{{invoiceNumber}}</strong> đã quá hạn. ' +
            'Kính mong Quý khách sắp xếp thanh toán sớm nhất có thể.',
        ) +
        detailCard([
          detailRow('Số hóa đơn', '{{invoiceNumber}}'),
          detailRow('Ngày đến hạn', '{{dueDate}}'),
          detailRow('Ngày quá hạn', '{{daysOverdue}} ngày'),
          detailRow('Còn phải thu', '{{remainingAmount}}', true),
        ]) +
        paymentBlock() +
        closing(),
    ),
  },
  {
    name: 'Nhắc quá hạn 7 ngày',
    reminderStage: 'Nhắc quá hạn 7 ngày',
    subject:
      'Nhắc lần 2: Hóa đơn {{invoiceNumber}} đã quá hạn {{daysOverdue}} ngày',
    bodyHtml: emailShell(
      greeting() +
        urgencyNote(
          'Đã quá hạn thanh toán',
          'danger',
          'Quá hạn {{daysOverdue}} ngày (hạn {{dueDate}})',
        ) +
        paragraph(
          'Đây là lần nhắc thứ hai về hóa đơn <strong>{{invoiceNumber}}</strong>. ' +
            'Kính mong Quý khách hoàn tất thanh toán sớm.',
        ) +
        detailCard([
          detailRow('Số hóa đơn', '{{invoiceNumber}}'),
          detailRow('Ngày đến hạn', '{{dueDate}}'),
          detailRow('Ngày quá hạn', '{{daysOverdue}} ngày'),
          detailRow('Còn phải thu', '{{remainingAmount}}', true),
        ]) +
        paymentBlock() +
        closing(),
    ),
  },
  {
    name: 'Nhắc quá hạn 30 ngày',
    reminderStage: 'Nhắc quá hạn 30 ngày',
    subject: 'Khẩn: Hóa đơn {{invoiceNumber}} đã quá hạn {{daysOverdue}} ngày',
    bodyHtml: emailShell(
      greeting() +
        urgencyNote(
          'Đã quá hạn thanh toán',
          'danger',
          'Quá hạn {{daysOverdue}} ngày (hạn {{dueDate}})',
        ) +
        paragraph(
          'Hóa đơn <strong>{{invoiceNumber}}</strong> đã quá hạn thanh toán lâu ngày. ' +
            'Kính mong Quý khách liên hệ bộ phận công nợ của {{organizationName}} ' +
            'sớm nhất có thể để được hỗ trợ xử lý.',
        ) +
        detailCard([
          detailRow('Số hóa đơn', '{{invoiceNumber}}'),
          detailRow('Ngày đến hạn', '{{dueDate}}'),
          detailRow('Ngày quá hạn', '{{daysOverdue}} ngày'),
          detailRow('Tổng còn phải thu', '{{remainingAmount}}', true),
        ]) +
        paymentBlock() +
        closing(),
    ),
  },
];

export function buildDefaultEmailTemplates(
  organizationId: string,
  now: Date,
): EmailTemplate[] {
  return DEFAULT_TEMPLATE_DEFINITIONS.map(
    (definition) =>
      new EmailTemplate({
        id: randomUUID(),
        organizationId,
        name: definition.name,
        subject: definition.subject,
        bodyHtml: definition.bodyHtml,
        reminderStage: definition.reminderStage,
        isDefault: true,
        createdAt: now,
        updatedAt: now,
        version: 1,
      }),
  );
}
