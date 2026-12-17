import { EmailTemplate } from '../domain/email-template';
import { HandlebarsTemplateCompiler } from '../infrastructure/handlebars-template-compiler.adapter';
import { RenderEmailTemplateUseCase } from './render-email-template.usecase';

function buildTemplate(subject: string, bodyHtml: string): EmailTemplate {
  return new EmailTemplate({
    id: 'tpl-1',
    organizationId: 'org-1',
    name: 'Test template',
    subject,
    bodyHtml,
    reminderStage: null,
    isDefault: false,
    createdAt: new Date('2026-08-01'),
    updatedAt: new Date('2026-08-01'),
    version: 1,
  });
}

describe('RenderEmailTemplateUseCase', () => {
  const useCase = new RenderEmailTemplateUseCase(
    new HandlebarsTemplateCompiler(),
  );

  it('substitutes every variable into subject and bodyHtml', () => {
    const template = buildTemplate(
      'Invoice {{invoiceNumber}} — {{organizationName}}',
      '<p>{{customerName}}, owes {{remainingAmount}} / {{originalAmount}}, due {{dueDate}}, {{daysOverdue}} days overdue</p>',
    );

    const result = useCase.render(template, {
      customerName: 'Company B',
      invoiceNumber: 'INV-001',
      originalAmount: 100,
      remainingAmount: 40,
      dueDate: '2026-08-10',
      daysOverdue: 5,
      organizationName: 'Casso AR',
      bankAccount: 'Vietcombank · 0071 0000 1234 567',
      bankAccountHolder: 'CONG TY AN TAM',
      contactEmail: 'congno@casso-ar.vn',
    });

    expect(result.subject).toBe('Invoice INV-001 — Casso AR');
    // The due date is reformatted for the reader, so it is no longer ISO.
    expect(result.bodyHtml).toBe(
      '<p>Company B, owes 40 ₫ / 100 ₫, due 10/08/2026, 5 days overdue</p>',
    );
  });

  it('formats the due date for Vietnamese readers instead of passing ISO through', () => {
    const template = buildTemplate('Hạn {{dueDate}}', '<p>Hạn {{dueDate}}</p>');

    const result = useCase.render(template, {
      customerName: 'ABC',
      invoiceNumber: 'INV-001',
      originalAmount: 100,
      remainingAmount: 40,
      dueDate: '2026-08-10',
      daysOverdue: 0,
      organizationName: 'Casso',
      bankAccount: '',
      bankAccountHolder: '',
      contactEmail: '',
    });

    // The stored value is an ISO date; the customer reads dd/MM/yyyy.
    expect(result.subject).toBe('Hạn 10/08/2026');
    expect(result.bodyHtml).toBe('<p>Hạn 10/08/2026</p>');
  });

  it('formats money as readable VND so customers never see raw integers', () => {
    const template = buildTemplate(
      'Hóa đơn {{invoiceNumber}}',
      '<p>Còn lại {{remainingAmount}} / {{originalAmount}}</p>',
    );

    const result = useCase.render(template, {
      customerName: 'ABC',
      invoiceNumber: 'INV-2026-0088',
      originalAmount: 50_000_000,
      remainingAmount: 20_000_000,
      dueDate: '2026-08-10',
      daysOverdue: 0,
      organizationName: 'Casso',
      bankAccount: 'Vietcombank · 0071 0000 1234 567',
      bankAccountHolder: 'CONG TY AN TAM',
      contactEmail: 'congno@casso-ar.vn',
    });

    expect(result.bodyHtml).toBe('<p>Còn lại 20.000.000 ₫ / 50.000.000 ₫</p>');
  });

  it('renders the bank account so the payer knows where to transfer', () => {
    const template = buildTemplate(
      'Hóa đơn {{invoiceNumber}}',
      '<p>Chuyển khoản: {{bankAccount}} — {{bankAccountHolder}}</p>',
    );

    const result = useCase.render(template, {
      customerName: 'ABC',
      invoiceNumber: 'INV-2026-0088',
      originalAmount: 50_000_000,
      remainingAmount: 20_000_000,
      dueDate: '2026-08-10',
      daysOverdue: 0,
      organizationName: 'Casso',
      bankAccount: 'Vietcombank · 0071 0000 1234 567',
      bankAccountHolder: 'CONG TY AN TAM',
      contactEmail: 'congno@casso-ar.vn',
    });

    expect(result.bodyHtml).toBe(
      '<p>Chuyển khoản: Vietcombank · 0071 0000 1234 567 — CONG TY AN TAM</p>',
    );
  });

  it('also returns a plain-text version for clients that block HTML', () => {
    const template = buildTemplate(
      'Hóa đơn {{invoiceNumber}}',
      '<p>Kính gửi <strong>{{customerName}}</strong>,</p><p>Còn phải thu: {{remainingAmount}}</p>',
    );

    const result = useCase.render(template, {
      customerName: 'ABC',
      invoiceNumber: 'INV-001',
      originalAmount: 100,
      remainingAmount: 40,
      dueDate: '2026-08-10',
      daysOverdue: 0,
      organizationName: 'Casso',
      bankAccount: '',
      bankAccountHolder: '',
      contactEmail: '',
    });

    // Text clients and screen readers get the message without markup.
    expect(result.text).toBe('Kính gửi ABC,\n\nCòn phải thu: 40 ₫');
    expect(result.text).not.toContain('<');
  });

  it('keeps link targets in the text part so a mailto is still usable', () => {
    const template = buildTemplate(
      'Hóa đơn {{invoiceNumber}}',
      '<p>Hỗ trợ: <a href="mailto:{{contactEmail}}">{{contactEmail}}</a></p>',
    );

    const result = useCase.render(template, {
      customerName: 'ABC',
      invoiceNumber: 'INV-001',
      originalAmount: 100,
      remainingAmount: 40,
      dueDate: '2026-08-10',
      daysOverdue: 0,
      organizationName: 'Casso',
      bankAccount: '',
      bankAccountHolder: '',
      contactEmail: 'congno@casso-ar.vn',
    });

    // Stripping tags alone left the bare address with no way to act on it.
    expect(result.text).toBe(
      'Hỗ trợ: congno@casso-ar.vn (mailto:congno@casso-ar.vn)',
    );
  });

  it('HTML-escapes variable values to prevent XSS (e.g. a customerName imported from Excel)', () => {
    const template = buildTemplate(
      'Hello {{customerName}}',
      '<p>{{customerName}}</p>',
    );

    const result = useCase.render(template, {
      customerName: '<script>alert(1)</script>',
      invoiceNumber: 'INV-001',
      originalAmount: 100,
      remainingAmount: 40,
      dueDate: '2026-08-10',
      daysOverdue: 5,
      organizationName: 'Casso AR',
      bankAccount: 'Vietcombank · 0071 0000 1234 567',
      bankAccountHolder: 'CONG TY AN TAM',
      contactEmail: 'congno@casso-ar.vn',
    });

    expect(result.subject).toBe('Hello &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.bodyHtml).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
  });
});
