import {
  type DraftLanguage,
  type DraftTone,
  ReceivableStatus,
} from '@casso-ar/shared-types';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import { escapeHtml } from '../../../../common/email/casso-email-template';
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
import { CopilotTurnLeaseLostError } from '../../domain/copilot-turn';
import type { CopilotJsonSchema } from '../copilot-tool-registry';
import type { ReminderConfirmationSnapshot } from '../draft-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type ICopilotPendingActionRepository,
  PENDING_ACTION_EXPIRY_MINUTES,
  type SendReminderEmailPayload,
} from '../pending-action-repository.port';
import type { RunWrite } from '../run-write';
import { DraftReminderEmailTool } from './draft-reminder-email.tool';

export const MAX_BATCH_DRAFTS = 10;

export const PREPARE_BATCH_REMINDER_DRAFTS_SCHEMA: CopilotJsonSchema = {
  type: 'object',
  properties: {
    receivableIds: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Receivable UUIDs to prepare reminder drafts for, at most 10. Use the receivableIds returned by findOverdueReceivables in this conversation.',
    },
  },
  required: ['receivableIds'],
};

export type PrepareBatchReminderDraftsItem =
  | {
      status: 'created';
      receivableId: string;
      draftId: string;
      pendingActionId: string;
      recipientEmail: string;
      subject: string;
      bodyHtml: string;
      tone: DraftTone | null;
      language: DraftLanguage | null;
    }
  | {
      status: 'failed';
      receivableId: string;
      errorCode: string;
      message: string;
    };

export interface PrepareBatchReminderDraftsResult {
  items: PrepareBatchReminderDraftsItem[];
  created: number;
  failed: number;
}

export interface PrepareBatchReminderDraftsInput {
  receivableIds: string[];
}

// What a Copilot turn keeps of an unfinished batch (#582).
export interface BatchDraftProgress {
  // receivableId → item an earlier attempt already finished.
  done: Record<string, unknown>;
  // With a manager, the item commits together with its draft.
  save(
    receivableId: string,
    item: PrepareBatchReminderDraftsItem,
    manager?: EntityManager,
  ): Promise<void>;
}

// Deterministic template from the receivable's real facts: preparing 10
// drafts must not depend on one model response holding 10 email bodies, and
// every draft stays editable on the batch confirmation screen before sending.
function buildReminderTemplate(facts: {
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: Date;
}): { subject: string; bodyHtml: string } {
  const amount = new Intl.NumberFormat('vi-VN').format(facts.remainingAmount);
  const dueDate = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(facts.dueDate);
  const invoicePart = facts.invoiceNumber
    ? `hóa đơn ${escapeHtml(facts.invoiceNumber)}`
    : 'khoản phải thu';
  return {
    subject: facts.invoiceNumber
      ? `Nhắc thanh toán hóa đơn ${facts.invoiceNumber}`
      : 'Nhắc thanh toán khoản phải thu',
    bodyHtml:
      `<p>Kính gửi ${escapeHtml(facts.customerName)},</p>` +
      `<p>Chúng tôi nhắc thanh toán ${invoicePart} với số tiền còn lại ${amount} VND, hạn thanh toán ${dueDate}.</p>` +
      '<p>Vui lòng thanh toán và phản hồi nếu cần hỗ trợ. Xin cảm ơn.</p>',
  };
}

@Injectable()
export class PrepareBatchReminderDraftsTool {
  static readonly NAME = 'prepareBatchReminderDrafts';

  constructor(
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    private readonly draftReminderEmailTool: DraftReminderEmailTool,
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional()
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo?: IInvoiceRepository,
    @Optional()
    @Inject(DISPUTE_REPOSITORY)
    private readonly disputeRepo?: IDisputeRepository,
  ) {}

  async execute(
    input: PrepareBatchReminderDraftsInput,
    organizationId: string,
    userId: string,
    conversationId: string,
    draftChoice?: { tone: DraftTone | null; language: DraftLanguage | null },
    progress?: BatchDraftProgress,
  ): Promise<PrepareBatchReminderDraftsResult> {
    if (
      !Array.isArray(input.receivableIds) ||
      input.receivableIds.length === 0 ||
      input.receivableIds.some(
        (id) => typeof id !== 'string' || id.length === 0,
      )
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'receivableIds phải là danh sách gồm ít nhất 1 khoản phải thu.',
      );
    }
    const uniqueIds = [...new Set(input.receivableIds)];
    if (uniqueIds.length > MAX_BATCH_DRAFTS) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Mỗi lượt chỉ chuẩn bị tối đa ${MAX_BATCH_DRAFTS} bản nháp nhắc thanh toán.`,
      );
    }
    // The cap is per turn, not per tool call: pendings already waiting in
    // this conversation count against it, so repeated calls in one turn (or
    // a new batch while an old one is still unconfirmed) cannot accumulate
    // past the limit.
    const liveCount = (
      await this.pendingActionRepo.findCurrentPendings(conversationId)
    ).filter(
      (action) =>
        Date.now() - action.createdAt.getTime() <=
        PENDING_ACTION_EXPIRY_MINUTES * 60_000,
    ).length;
    // An unfinished batch already counts its own drafts among the pending ones.
    const done = progress?.done ?? {};
    const remaining = uniqueIds.filter((id) => !Object.hasOwn(done, id));
    if (remaining.length + liveCount > MAX_BATCH_DRAFTS) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Đã có ${liveCount} đề xuất gửi đang chờ xác nhận; mỗi lượt chỉ chuẩn bị tối đa ${MAX_BATCH_DRAFTS} bản nháp.`,
      );
    }

    const items: PrepareBatchReminderDraftsItem[] = [];
    for (const receivableId of uniqueIds) {
      if (Object.hasOwn(done, receivableId)) {
        items.push(done[receivableId] as PrepareBatchReminderDraftsItem);
        continue;
      }
      try {
        items.push(
          await this.prepareOne(
            receivableId,
            organizationId,
            userId,
            conversationId,
            draftChoice,
            progress,
          ),
        );
      } catch (error) {
        // Another process owns the turn now: stop the whole batch (#582).
        if (error instanceof CopilotTurnLeaseLostError) throw error;
        const failed: PrepareBatchReminderDraftsItem =
          error instanceof AppError
            ? {
                status: 'failed',
                receivableId,
                errorCode: error.errorCode,
                message: error.message,
              }
            : {
                status: 'failed',
                receivableId,
                errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
                message: 'Không chuẩn bị được bản nháp nhắc thanh toán.',
              };
        await progress?.save(receivableId, failed);
        items.push(failed);
      }
    }
    const created = items.filter((item) => item.status === 'created').length;
    return { items, created, failed: items.length - created };
  }

  private async prepareOne(
    receivableId: string,
    organizationId: string,
    userId: string,
    conversationId: string,
    draftChoice?: { tone: DraftTone | null; language: DraftLanguage | null },
    progress?: BatchDraftProgress,
  ): Promise<PrepareBatchReminderDraftsItem> {
    const receivable = await this.receivableRepo.findById(receivableId);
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
    if (!customer.email?.trim()) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Khách hàng chưa có email hợp lệ.',
      );
    }
    if (
      receivable.status !== ReceivableStatus.OPEN &&
      receivable.status !== ReceivableStatus.PARTIALLY_PAID
    ) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Khoản phải thu không còn đủ điều kiện nhắc thanh toán.',
      );
    }
    if (receivable.remainingAmount <= 0) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Khoản phải thu đã được thanh toán hết.',
      );
    }
    const dispute = this.disputeRepo
      ? await this.disputeRepo.findOpenDispute(receivable.id)
      : null;
    if (dispute) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Khoản phải thu đang có tranh chấp.',
      );
    }
    const invoice =
      receivable.invoiceId && this.invoiceRepo
        ? await this.invoiceRepo.findById(receivable.invoiceId)
        : null;
    const invoiceNumber =
      invoice?.organizationId === organizationId ? invoice.invoiceNumber : null;
    const { subject, bodyHtml } = buildReminderTemplate({
      customerName: customer.name,
      invoiceNumber,
      remainingAmount: receivable.remainingAmount,
      dueDate: receivable.dueDate,
    });
    const snapshot: ReminderConfirmationSnapshot = {
      organizationId,
      receivableId: receivable.id,
      customerEmail: customer.email,
      invoiceNumber,
      dueDate: receivable.dueDate.toISOString(),
      receivableStatus: receivable.status,
      remainingAmount: receivable.remainingAmount,
      hasOpenDispute: false,
    };

    let item: PrepareBatchReminderDraftsItem | undefined;
    const runWrite: RunWrite = (write) =>
      this.dataSource.transaction((manager) => write(manager));
    await this.draftReminderEmailTool.execute(
      {
        receivableId: receivable.id,
        subject,
        bodyHtml,
        tone: draftChoice?.tone ?? null,
        language: draftChoice?.language ?? null,
      },
      organizationId,
      userId,
      runWrite,
      async (draft, manager) => {
        const payload: SendReminderEmailPayload = {
          draftId: draft.draftId,
          receivableId: receivable.id,
          snapshot,
          customerName: customer.name,
          invoiceNumber,
          remainingAmount: receivable.remainingAmount,
          dueDate: receivable.dueDate.toISOString(),
        };
        const action = await this.pendingActionRepo.create(
          conversationId,
          payload,
          manager,
        );
        item = {
          status: 'created',
          receivableId: receivable.id,
          draftId: draft.draftId,
          pendingActionId: action.id,
          recipientEmail: draft.recipientEmail,
          subject: draft.subject,
          bodyHtml: draft.bodyHtml,
          tone: draft.tone,
          language: draft.language,
        };
        await progress?.save(receivableId, item, manager);
      },
    );
    if (!item) throw new Error('The batch draft write runner did not run.');
    return item;
  }
}
