import { Inject, Injectable } from '@nestjs/common';
import type { EmailTemplate } from '../domain/email-template';
import {
  type ITemplateCompiler,
  TEMPLATE_COMPILER,
} from './template-compiler.port';

export interface EmailTemplateRenderData {
  customerName: string;
  invoiceNumber: string;
  originalAmount: number;
  remainingAmount: number;
  dueDate: string;
  daysOverdue: number;
  organizationName: string;
  /** Bank name and account number of the organization's primary active connection. */
  bankAccount: string;
  /** The holder registered on that bank account, which the payer verifies. */
  bankAccountHolder: string;
  /** A human the customer can reach, shown in the footer. */
  contactEmail: string;
}

export interface RenderedEmail {
  subject: string;
  bodyHtml: string;
  /** Plain-text alternative for clients that block HTML and for screen readers. */
  text: string;
}

/** Template values after formatting: money is a readable string, not an integer. */
type TemplateVariables = Omit<
  EmailTemplateRenderData,
  'originalAmount' | 'remainingAmount'
> & {
  originalAmount: string;
  remainingAmount: string;
};

function formatVnd(amount: number): string {
  return `${amount.toLocaleString('vi-VN')} ₫`;
}

// The stored due date is ISO (yyyy-mm-dd); Vietnamese readers expect
// dd/mm/yyyy. Anything unparseable is passed through untouched.
function formatDueDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  }
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

// Derived from the rendered HTML rather than a second hand-written template:
// one source cannot drift out of sync with the other.
export function htmlToText(html: string): string {
  return (
    html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<div style="display:none[\s\S]*?<\/div>/i, '')
      // Keep the target next to the label: a bare address in plain text has
      // nothing to click, and the URL is the only actionable part.
      .replace(
        /<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
        (_, href: string, label: string) => `${label} (${href})`,
      )
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|tr|h1|h2|table|div)>/gi, '\n\n')
      .replace(/<\/td>/gi, '  ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&zwnj;/g, '')
      .replace(/&#847;/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      // &amp; last: decoding it earlier would turn "&amp;lt;" into "<".
      .replace(/&amp;/g, '&')
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, '').replace(/^[ \t]+/g, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

@Injectable()
export class RenderEmailTemplateUseCase {
  constructor(
    @Inject(TEMPLATE_COMPILER)
    private readonly templateCompiler: ITemplateCompiler,
  ) {}

  render(
    template: EmailTemplate,
    data: EmailTemplateRenderData,
  ): RenderedEmail {
    const formatted: TemplateVariables = {
      ...data,
      // Customers must never see raw VND integers (20000000) in an email.
      originalAmount: formatVnd(data.originalAmount),
      remainingAmount: formatVnd(data.remainingAmount),
      dueDate: formatDueDate(data.dueDate),
    };
    const subject = this.templateCompiler.compile(template.subject, {
      ...formatted,
    });
    const bodyHtml = this.templateCompiler.compile(template.bodyHtml, {
      ...formatted,
    });
    return { subject, bodyHtml, text: htmlToText(bodyHtml) };
  }
}
