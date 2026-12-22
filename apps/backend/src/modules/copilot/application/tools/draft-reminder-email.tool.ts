import { randomUUID } from 'node:crypto';
import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../../../common/errors/app-error';
import { ErrorCode } from '../../../../common/errors/error-code';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../../customers/application/customer-repository.port';
import {
  DISPUTE_REPOSITORY,
  type IDisputeRepository,
} from '../../../disputes/application/dispute-repository.port';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY,
} from '../../../invoices/application/invoice-repository.port';
import type { IReceivableRepository } from '../../../receivables/application/receivable-repository.port';
import { RECEIVABLE_REPOSITORY } from '../../../receivables/application/receivable-repository.port';
import { WRITTEN_STYLE_PROPERTIES } from '../copilot-memory-context';
import type { CopilotJsonSchema } from '../copilot-tool-registry';
import {
  COPILOT_DRAFT_REPOSITORY,
  type ICopilotDraftRepository,
} from '../draft-repository.port';
import type { RunWrite } from '../run-write';
import { sanitizeEmailHtml } from '../sanitize-email-html';

export const MAX_SUBJECT_LENGTH = 200;
export const MAX_BODY_HTML_LENGTH = 20_000;

export const DRAFT_REMINDER_EMAIL_SCHEMA: CopilotJsonSchema = {
  type: 'object',
  properties: {
    receivableId: {
      type: 'string',
      description: 'The receivable UUID to draft a reminder for',
    },
    subject: {
      type: 'string',
      maxLength: MAX_SUBJECT_LENGTH,
      description:
        'The email subject line, written in the language requested for this draft (Vietnamese by default), based on real receivable data',
    },
    bodyHtml: {
      type: 'string',
      maxLength: MAX_BODY_HTML_LENGTH,
      description:
        'The email body as HTML, written in the language and tone requested for this draft (Vietnamese, professional by default), using the real remaining amount and due date from a prior read tool call',
    },
    ...WRITTEN_STYLE_PROPERTIES,
  },
  required: ['receivableId', 'subject', 'bodyHtml'],
};

export interface DraftReminderEmailResult {
  draftId: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export interface DraftReminderEmailInput {
  receivableId: string;
  subject: string;
  bodyHtml: string;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
}

@Injectable()
export class DraftReminderEmailTool {
  static readonly NAME = 'draftReminderEmail';

  constructor(
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(COPILOT_DRAFT_REPOSITORY)
    private readonly draftRepo: ICopilotDraftRepository,
    @Optional()
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo?: IInvoiceRepository,
    @Optional()
    @Inject(DISPUTE_REPOSITORY)
    private readonly disputeRepo?: IDisputeRepository,
  ) {}

  async execute(
    input: DraftReminderEmailInput,
    organizationId: string,
    userId: string,
    runWrite?: RunWrite,
    afterWrite?: (
      result: DraftReminderEmailResult,
      manager: EntityManager,
    ) => Promise<void>,
  ): Promise<DraftReminderEmailResult> {
    if (!input.subject || input.subject.length > MAX_SUBJECT_LENGTH) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Tiêu đề email phải có từ 1 đến ${MAX_SUBJECT_LENGTH} ký tự.`,
      );
    }
    if (!input.bodyHtml || input.bodyHtml.length > MAX_BODY_HTML_LENGTH) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Nội dung email phải có từ 1 đến ${MAX_BODY_HTML_LENGTH} ký tự.`,
      );
    }

    const receivable = await this.receivableRepo.findById(input.receivableId);
    if (!receivable) {
      throw new AppError(
        ErrorCode.RECEIVABLE_NOT_FOUND,
        'Không tìm thấy khoản phải thu.',
      );
    }
    if (receivable.organizationId !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Khoản phải thu không thuộc tổ chức hiện tại.',
      );
    }

    const customer = await this.customerRepo.findById(receivable.customerId);
    if (!customer) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy khách hàng của khoản phải thu này.',
      );
    }
    if (customer.organizationId !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Khách hàng không thuộc tổ chức hiện tại.',
      );
    }

    const invoice =
      receivable.invoiceId && this.invoiceRepo
        ? await this.invoiceRepo.findById(receivable.invoiceId)
        : null;
    const dispute = this.disputeRepo
      ? await this.disputeRepo.findOpenDispute(receivable.id)
      : null;
    const subject = input.subject.trim();
    const bodyHtml = sanitizeEmailHtml(input.bodyHtml);
    const draftId = randomUUID();

    const draftRecord = {
      id: draftId,
      organizationId,
      userId,
      receivableId: receivable.id,
      recipientEmail: customer.email,
      subject,
      bodyHtml,
      tone: input.tone ?? null,
      language: input.language ?? null,
      createdAt: new Date(),
      snapshot: {
        organizationId,
        receivableId: receivable.id,
        customerEmail: customer.email,
        invoiceNumber:
          invoice?.organizationId === organizationId
            ? invoice.invoiceNumber
            : null,
        dueDate: receivable.dueDate.toISOString(),
        receivableStatus: receivable.status,
        remainingAmount: receivable.remainingAmount,
        hasOpenDispute: Boolean(dispute),
      },
    };
    const result: DraftReminderEmailResult = {
      draftId,
      receivableId: receivable.id,
      recipientEmail: customer.email,
      subject,
      bodyHtml,
      tone: input.tone ?? null,
      language: input.language ?? null,
    };
    if (runWrite) {
      return runWrite(async (manager) => {
        await this.draftRepo.save(draftRecord, manager);
        await afterWrite?.(result, manager);
        return result;
      });
    }
    if (afterWrite) throw new Error('An after-write hook requires a runner.');
    await this.draftRepo.save(draftRecord);
    return result;
  }
}
