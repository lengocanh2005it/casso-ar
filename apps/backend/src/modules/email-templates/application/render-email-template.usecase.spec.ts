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

  it('substitutes all 7 fixed variables into subject and bodyHtml', () => {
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
    });

    expect(result.subject).toBe('Invoice INV-001 — Casso AR');
    expect(result.bodyHtml).toBe(
      '<p>Company B, owes 40 ₫ / 100 ₫, due 2026-08-10, 5 days overdue</p>',
    );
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
    });

    expect(result.bodyHtml).toBe(
      '<p>Chuyển khoản: Vietcombank · 0071 0000 1234 567 — CONG TY AN TAM</p>',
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
    });

    expect(result.subject).toBe('Hello &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(result.bodyHtml).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
  });
});
