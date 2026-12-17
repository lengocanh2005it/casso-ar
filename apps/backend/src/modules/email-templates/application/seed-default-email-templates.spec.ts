import { buildDefaultEmailTemplates } from './seed-default-email-templates';

describe('buildDefaultEmailTemplates', () => {
  const templates = buildDefaultEmailTemplates('org-1', new Date());

  it('ships a branded table-based shell for every default template', () => {
    for (const template of templates) {
      expect(template.bodyHtml).toContain('<table');
      expect(template.bodyHtml).toContain('role="presentation"');
      expect(template.bodyHtml).toContain('{{organizationName}}');
    }
  });

  it('uses a fluid email canvas that fits narrow previews', () => {
    for (const template of templates) {
      expect(template.bodyHtml).toContain('width="100%"');
      expect(template.bodyHtml).toContain('max-width:600px');
      expect(template.bodyHtml).not.toContain('width="600"');
    }
  });

  it('keeps the four seeded reminder stages wired to their rules', () => {
    expect(templates.map((t) => t.reminderStage)).toEqual([
      'Nhắc trước hạn 3 ngày',
      'Nhắc quá hạn 1 ngày',
      'Nhắc quá hạn 7 ngày',
      'Nhắc quá hạn 30 ngày',
    ]);
  });

  it('surfaces the amount as a right-aligned figure rather than a sentence', () => {
    const preDue = templates[0];
    expect(preDue.bodyHtml).toContain('Còn phải thu');
    expect(preDue.bodyHtml).toContain('{{remainingAmount}}');
    expect(preDue.bodyHtml).toContain('align="right"');
  });

  it('only uses the nine allowed Handlebars variables', () => {
    const allowed = new Set([
      'customerName',
      'invoiceNumber',
      'originalAmount',
      'remainingAmount',
      'dueDate',
      'daysOverdue',
      'organizationName',
      'bankAccount',
      'bankAccountHolder',
    ]);

    for (const template of templates) {
      for (const [, name] of template.bodyHtml.matchAll(
        /\{\{\s*([A-Za-z]\w*)\s*\}\}/g,
      )) {
        expect(allowed.has(name)).toBe(true);
      }
    }
  });

  it('gives every reminder a payment block and a call to action', () => {
    for (const template of templates) {
      // A reminder that only lists the amount leaves the payer with nowhere
      // to send the money and nothing to click.
      expect(template.bodyHtml).toContain('Chuyển khoản thanh toán');
      expect(template.bodyHtml).toContain('{{bankAccount}}');
      // The beneficiary must be the account's holder, not the display name.
      expect(template.bodyHtml).toContain('{{bankAccountHolder}}');
      expect(template.bodyHtml).toContain('data-testid="email-cta"');
      expect(template.bodyHtml).toContain('Thanh toán ngay');
      // The CTA ships in every client, including ones that strip buttons.
      expect(template.bodyHtml).toMatch(/<a [^>]*href="#chuyen-khoan"/);
      // A default template must never carry a real account number.
      expect(template.bodyHtml).not.toMatch(/\[Số tài khoản\]/);
    }
  });

  it('warns how close the invoice is to its due date', () => {
    const [preDue, overdue] = templates;

    expect(preDue.bodyHtml).toContain('Sắp đến hạn thanh toán');
    expect(overdue.bodyHtml).toContain('Đã quá hạn thanh toán');
  });

  it('never emits a triple-brace unescaped token', () => {
    for (const template of templates) {
      expect(template.bodyHtml).not.toContain('{{{');
    }
  });
});
