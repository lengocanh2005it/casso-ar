import { hasDisallowedHandlebarsVariable } from './email-template-variables.validator';

describe('hasDisallowedHandlebarsVariable', () => {
  it('allows a template using all 7 allowed variables', () => {
    const value =
      'Xin chào {{customerName}}, hóa đơn {{invoiceNumber}} số tiền gốc {{originalAmount}}, ' +
      'còn lại {{remainingAmount}}, hạn thanh toán {{dueDate}}, quá hạn {{daysOverdue}} ngày. ' +
      'Trân trọng, {{organizationName}}.';

    expect(hasDisallowedHandlebarsVariable(value)).toBe(false);
  });

  it('allows the bank account variable so reminders can name where to pay', () => {
    expect(
      hasDisallowedHandlebarsVariable(
        'Chuyển khoản tới {{bankAccount}} ({{bankAccountHolder}})',
      ),
    ).toBe(false);
  });

  it('allows an if-block around an allowed variable', () => {
    expect(
      hasDisallowedHandlebarsVariable(
        '{{#if bankAccount}}CK: {{bankAccount}}{{else}}Liên hệ công nợ.{{/if}}',
      ),
    ).toBe(false);
  });

  it('rejects an if-block around an unknown variable', () => {
    expect(hasDisallowedHandlebarsVariable('{{#if hacker}}x{{/if}}')).toBe(
      true,
    );
  });

  it('rejects an unknown variable name', () => {
    expect(hasDisallowedHandlebarsVariable('Hi {{someRandomVariable}}')).toBe(
      true,
    );
  });

  it('rejects triple-stash syntax even for an allowed variable', () => {
    expect(hasDisallowedHandlebarsVariable('Hi {{{customerName}}}')).toBe(true);
  });

  it('allows plain text with no Handlebars tokens', () => {
    expect(
      hasDisallowedHandlebarsVariable('Hello there, no variables here'),
    ).toBe(false);
  });
});
