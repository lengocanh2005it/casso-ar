import { randomUUID } from 'node:crypto';
import { ReceivableStatus } from '@casso-ar/shared-types';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { REMINDER_EXECUTION_REPOSITORY } from '../../../common/tokens/reminder-execution.token';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../customers/application/customer-repository.port';
import {
  DISPUTE_REPOSITORY,
  type IDisputeRepository,
} from '../../disputes/application/dispute-repository.port';
import {
  EMAIL_TEMPLATE_REPOSITORY,
  type IEmailTemplateRepository,
} from '../../email-templates/application/email-template-repository.port';
import { EmailTemplate } from '../../email-templates/domain/email-template';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY,
} from '../../invoices/application/invoice-repository.port';
import { EmailService } from '../../notifications/application/email.service';
import {
  type IReceivableRepository,
  RECEIVABLE_REPOSITORY,
} from '../../receivables/application/receivable-repository.port';
import { type IReminderExecutionRepository } from '../../reminders/application/reminder-execution-repository.port';
import {
  ReminderExecution,
  ReminderExecutionStatus,
} from '../../reminders/domain/reminder-execution';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import {
  COPILOT_DRAFT_REPOSITORY,
  type CopilotDraft,
  type ICopilotDraftRepository,
} from './draft-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type CopilotPendingAction,
  type ICopilotPendingActionRepository,
  PENDING_ACTION_EXPIRY_MINUTES,
  type ReminderConfirmationSnapshot,
} from './pending-action-repository.port';

@Injectable()
export class ConfirmPendingActionUseCase {
  constructor(
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    @Inject(COPILOT_DRAFT_REPOSITORY)
    private readonly draftRepo: ICopilotDraftRepository,
    @Inject(EMAIL_TEMPLATE_REPOSITORY)
    private readonly emailTemplateRepo: IEmailTemplateRepository,
    @Inject(REMINDER_EXECUTION_REPOSITORY)
    private readonly reminderExecutionRepo: IReminderExecutionRepository,
    private readonly emailService: EmailService,
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo?: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo?: ICustomerRepository,
    @Inject(DISPUTE_REPOSITORY)
    private readonly disputeRepo?: IDisputeRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo?: IInvoiceRepository,
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo?: ICopilotConversationRepository,
  ) {}

  async execute(
    pendingActionId: string,
    resolvedByUserId: string,
  ): Promise<{ reminderExecutionId: string }> {
    const candidate = this.pendingActionRepo.findById
      ? await this.pendingActionRepo.findById(pendingActionId)
      : null;
    let action =
      candidate ??
      (await this.pendingActionRepo.confirmIfPending(
        pendingActionId,
        resolvedByUserId,
      ));
    if (!action) {
      throw this.conflict('ACTION_NOT_PENDING');
    }
    const confirmedAction = action;
    if (candidate) {
      if (
        candidate.status !== 'PENDING' ||
        candidate.organizationId !== confirmedAction.organizationId
      ) {
        throw this.conflict('ACTION_NOT_PENDING');
      }
      if (
        candidate.resolvedByUserId &&
        candidate.resolvedByUserId !== resolvedByUserId
      ) {
        throw this.conflict('ACTION_OWNER_MISMATCH');
      }
    }
    if (this.isExpired(confirmedAction)) {
      await this.pendingActionRepo.markExpired(pendingActionId);
      throw new AppError(
        ErrorCode.CONFLICT,
        'Đề xuất gửi email đã hết hạn — vui lòng yêu cầu Copilot soạn lại.',
        { reason: 'EXPIRED' },
      );
    }

    const draft = await this.draftRepo.findById(action.payload.draftId);
    if (!draft) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        `Không tìm thấy bản nháp email ${action.payload.draftId}.`,
      );
    }
    this.assertDraftMatchesAction(action, draft);
    await this.assertCurrentFacts(action, draft);
    if (candidate) {
      const confirmed = await this.dataSource.transaction(async (manager) => {
        const claimed = await this.pendingActionRepo.confirmIfPending(
          pendingActionId,
          resolvedByUserId,
          manager,
        );
        if (!claimed) throw this.conflict('ACTION_NOT_PENDING');
        await this.conversationRepo?.appendGuidedEvent(
          {
            conversationId: claimed.conversationId,
            role: 'GUIDED',
            content: '',
            toolCalls: null,
            guidedEvent: {
              flowId: claimed.payload.flowId ?? claimed.id,
              step: 'COMPLETED',
              status: 'COMPLETED',
              receivableId: claimed.payload.receivableId,
              customerName: claimed.payload.customerName ?? null,
              invoiceNumber: claimed.payload.invoiceNumber ?? null,
            },
            createdAt: new Date(),
          },
          manager,
        );
        return claimed;
      });
      action = confirmed;
    }

    const now = new Date();
    const template = new EmailTemplate({
      id: randomUUID(),
      organizationId: action.organizationId,
      name: `Copilot draft ${draft.id}`,
      subject: draft.subject,
      bodyHtml: draft.bodyHtml,
      reminderStage: null,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
    const execution = new ReminderExecution({
      id: randomUUID(),
      organizationId: action.organizationId,
      receivableId: action.payload.receivableId,
      reminderRuleId: null,
      copilotDraftId: draft.id,
      minIntervalDays: null,
      executionDate: now,
      sentAt: null,
      status: ReminderExecutionStatus.PENDING,
      skipReason: null,
      providerMessageId: null,
      failureReason: null,
      createdAt: now,
    });

    // Both rows must land together — a crash between them would otherwise
    // leave an orphaned EmailTemplate with no matching execution. EmailService
    // is called after the transaction commits, never inside it.
    await this.dataSource.transaction(async (manager) => {
      await this.emailTemplateRepo.save(template, manager);
      await this.reminderExecutionRepo.save(execution, manager);
    });

    await this.emailService.sendReminderEmail({
      receivableId: action.payload.receivableId,
      templateId: template.id,
      reminderExecutionId: execution.id,
    });

    return { reminderExecutionId: execution.id };
  }

  private isExpired(action: CopilotPendingAction): boolean {
    return (
      Date.now() - action.createdAt.getTime() >
      PENDING_ACTION_EXPIRY_MINUTES * 60 * 1000
    );
  }

  private assertDraftMatchesAction(
    action: CopilotPendingAction,
    draft: CopilotDraft,
  ): void {
    if (
      draft.organizationId !== action.organizationId ||
      draft.receivableId !== action.payload.receivableId
    ) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Bản nháp email không khớp với đề xuất gửi.',
        { reason: 'DRAFT_MISMATCH' },
      );
    }
  }

  private async assertCurrentFacts(
    action: CopilotPendingAction,
    draft: CopilotDraft,
  ): Promise<void> {
    if (!this.receivableRepo || !this.customerRepo || !this.disputeRepo) return;
    const receivable = await this.receivableRepo.findById(
      action.payload.receivableId,
    );
    const customer = receivable
      ? await this.customerRepo.findById(receivable.customerId)
      : null;
    const dispute = receivable
      ? await this.disputeRepo.findOpenDispute(receivable.id)
      : null;
    if (!receivable || receivable.organizationId !== action.organizationId)
      throw this.conflict('RECEIVABLE_TENANT_MISMATCH');
    const invoice =
      receivable.invoiceId && this.invoiceRepo
        ? await this.invoiceRepo.findById(receivable.invoiceId)
        : null;
    const invoiceNumber =
      invoice?.organizationId === action.organizationId
        ? invoice.invoiceNumber
        : null;
    if (
      ![ReceivableStatus.OPEN, ReceivableStatus.PARTIALLY_PAID].includes(
        receivable.status,
      )
    )
      throw this.conflict('RECEIVABLE_STATUS_INVALID');
    if (receivable.remainingAmount <= 0)
      throw this.conflict('REMAINING_AMOUNT_INVALID');
    if (dispute) throw this.conflict('OPEN_DISPUTE');
    if (
      !customer ||
      customer.organizationId !== action.organizationId ||
      customer.email !== draft.recipientEmail
    )
      throw this.conflict('CUSTOMER_EMAIL_MISMATCH');
    const snapshot = action.payload.snapshot;
    if (
      snapshot &&
      !this.snapshotMatches(
        snapshot,
        receivable,
        customer.email,
        invoiceNumber,
        Boolean(dispute),
      )
    )
      throw this.conflict('SNAPSHOT_MISMATCH');
  }

  private snapshotMatches(
    snapshot: ReminderConfirmationSnapshot,
    receivable: {
      organizationId: string;
      id: string;
      dueDate: Date;
      status: string;
      remainingAmount: number;
    },
    customerEmail: string,
    invoiceNumber: string | null,
    hasOpenDispute: boolean,
  ): boolean {
    return (
      snapshot.organizationId === receivable.organizationId &&
      snapshot.receivableId === receivable.id &&
      snapshot.customerEmail === customerEmail &&
      snapshot.invoiceNumber === invoiceNumber &&
      snapshot.dueDate === receivable.dueDate.toISOString() &&
      snapshot.receivableStatus === receivable.status &&
      snapshot.remainingAmount === receivable.remainingAmount &&
      snapshot.hasOpenDispute === hasOpenDispute
    );
  }

  private conflict(reason: string): AppError {
    return new AppError(
      ErrorCode.CONFLICT,
      'Đề xuất gửi email không còn hợp lệ.',
      { reason },
    );
  }
}
