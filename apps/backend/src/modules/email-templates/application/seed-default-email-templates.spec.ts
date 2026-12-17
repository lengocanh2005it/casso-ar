import {
  buildDefaultEmailTemplates,
  detailCard,
  detailRow,
  emailShell,
  paymentBlock,
} from './seed-default-email-templates';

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

  it('only uses the ten allowed Handlebars variables', () => {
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
      'contactEmail',
    ]);

    for (const template of templates) {
      for (const [, name] of template.bodyHtml.matchAll(
        /\{\{\s*([A-Za-z]\w*)\s*\}\}/g,
      )) {
        // `{{else}}` is a section tag, not a variable.
        if (name === 'else') continue;
        expect(allowed.has(name)).toBe(true);
      }
    }
  });

  it('gives every reminder a payment block with no dead call to action', () => {
    for (const template of templates) {
      // A reminder that only lists the amount leaves the payer with nowhere
      // to send the money.
      expect(template.bodyHtml).toContain('Chuyển khoản thanh toán');
      expect(template.bodyHtml).toContain('{{bankAccount}}');
      // The beneficiary must be the account's holder, not the display name.
      expect(template.bodyHtml).toContain('{{bankAccountHolder}}');
      // The CTA pointed at an in-email anchor, which is not an action; a real
      // payment page does not exist for customers yet.
      expect(template.bodyHtml).not.toContain('email-cta');
      expect(template.bodyHtml).not.toContain('Thanh toán ngay');
      // A default template must never carry a real account number.
      expect(template.bodyHtml).not.toMatch(/\[Số tài khoản\]/);
    }
  });

  it('points the customer at a human in the footer', () => {
    for (const template of templates) {
      // "Do not reply" without an alternative left the customer stranded.
      expect(template.bodyHtml).toContain('{{contactEmail}}');
      expect(template.bodyHtml).toContain('Casso AR');
    }
  });

  it('warns how close the invoice is to its due date', () => {
    const [preDue, overdue] = templates;

    expect(preDue.bodyHtml).toContain('Sắp đến hạn thanh toán');
    expect(overdue.bodyHtml).toContain('Đã quá hạn thanh toán');
  });

  it('the payment block degrades to a message when no bank account is known', () => {
    const block = paymentBlock();

    // Without a connection the two rows used to render blank, which reads as
    // a broken email rather than "ask us for the account".
    expect(block).toMatch(/\{\{#if bankAccount\}\}/);
    expect(block).toContain('Liên hệ bộ phận công nợ');
    expect(block).toMatch(/\{\{\/if\}\}/);
  });

  it('closes the details card without a dangling rule on the last row', () => {
    const card = detailCard([
      detailRow('Số hóa đơn', 'HD-1'),
      detailRow('Còn phải thu', '10 ₫', true),
    ]);

    // Each row carries two bottom borders (label + value). The last row kept
    // them, drawing a line just above the card's own border.
    const borders = card.split('border-bottom').length - 1;
    expect(borders).toBe(2);
  });

  it('hides a preheader that summarizes the invoice in the inbox list', () => {
    const shell = emailShell('');

    // Without it, inbox previews showed the first words of the body
    // ("Kính gửi …") instead of the amount and the due date.
    expect(shell).toContain('{{invoiceNumber}}');
    expect(shell).toContain('{{remainingAmount}}');
    expect(shell).toMatch(/display:none/);
  });

  it('shows the Casso AR logo in the header with alt text for blocked images', () => {
    const shell = emailShell('');

    // Same CID asset the auth emails already embed.
    expect(shell).toContain('src="cid:casso-ar-logo"');
    expect(shell).toContain('alt="Casso AR"');
  });

  it('never emits a triple-brace unescaped token', () => {
    for (const template of templates) {
      expect(template.bodyHtml).not.toContain('{{{');
    }
  });
});
