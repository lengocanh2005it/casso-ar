import { randomUUID } from 'node:crypto';
import {
  DraftLanguage,
  DraftTone,
  Permission,
  ReceivableStatus,
  ROLE_PERMISSIONS,
} from '@casso-ar/shared-types';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  AI_CHAT_PROVIDER,
  type IAIChatProvider,
} from '../../../common/ai/ai-chat-provider.port';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { PlanLimitService } from '../../billing/application/plan-limit.service';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../customers/application/customer-repository.port';
import {
  DISPUTE_REPOSITORY,
  type IDisputeRepository,
} from '../../disputes/application/dispute-repository.port';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY,
} from '../../invoices/application/invoice-repository.port';
import {
  type IReceivableRepository,
  RECEIVABLE_REPOSITORY,
} from '../../receivables/application/receivable-repository.port';
import {
  AI_USAGE_LOG_REPOSITORY,
  type IAIUsageLogRepository,
} from './ai-usage-log-repository.port';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import {
  type OrganizationDefaultField,
  renderCopilotMemoryBlock,
  renderOrganizationDefaultNote,
  resolveWrittenStyle,
  splitDraftChoice,
  WRITTEN_STYLE_PROPERTIES,
} from './copilot-memory-context';
import { ListCopilotMemoriesUseCase } from './list-copilot-memories.usecase';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type ICopilotPendingActionRepository,
} from './pending-action-repository.port';
import type { RunWrite } from './run-write';
import { DraftReminderEmailTool } from './tools/draft-reminder-email.tool';

const GUIDED_TOOL = {
  name: 'recordGuidedDraft',
  description: 'Record one reminder email draft.',
  parameters: {
    type: 'object',
    properties: { subject: { type: 'string' }, bodyHtml: { type: 'string' } },
    required: ['subject', 'bodyHtml'],
    additionalProperties: false,
  },
};

const GUIDED_TOOL_WITH_STYLE = {
  ...GUIDED_TOOL,
  parameters: {
    ...GUIDED_TOOL.parameters,
    properties: {
      ...GUIDED_TOOL.parameters.properties,
      ...WRITTEN_STYLE_PROPERTIES,
    },
  },
};

export interface CreateGuidedReminderDraftInput {
  conversationId: string;
  flowId: string;
  customerId: string;
  receivableId: string;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
  /** Trường nào ở trên chỉ là mặc định của tổ chức, không phải người dùng chọn. */
  organizationDefaultFields?: OrganizationDefaultField[];
}

@Injectable()
export class CreateGuidedReminderDraftUseCase {
  constructor(
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo: ICopilotConversationRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingRepo: ICopilotPendingActionRepository,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(DISPUTE_REPOSITORY)
    private readonly disputeRepo: IDisputeRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo: IInvoiceRepository,
    @Inject(AI_CHAT_PROVIDER) private readonly aiProvider: IAIChatProvider,
    private readonly tenantContext: TenantContextService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly draftTool: DraftReminderEmailTool,
    private readonly planLimitService: PlanLimitService,
    @Inject(AI_USAGE_LOG_REPOSITORY)
    private readonly usageLogRepo: IAIUsageLogRepository,
    private readonly listCopilotMemories: ListCopilotMemoriesUseCase,
  ) {}

  async execute(input: CreateGuidedReminderDraftInput) {
    const user = this.tenantContext.getCurrentUser();
    if (!user) throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    if (
      !(ROLE_PERMISSIONS[user.role] ?? []).includes(
        Permission.REMINDER_SEND_MANUAL,
      )
    )
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền gửi nhắc thanh toán.',
      );
    const conversation = await this.conversationRepo.findById(
      input.conversationId,
    );
    if (!conversation || conversation.userId !== user.userId)
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền truy cập cuộc hội thoại này.',
      );
    if (await this.pendingRepo.findCurrentPending(input.conversationId))
      throw new AppError(
        ErrorCode.CONFLICT,
        'Cuộc hội thoại đã có đề xuất gửi đang chờ xác nhận.',
      );
    const receivable = await this.receivableRepo.findById(input.receivableId);
    const customer = receivable
      ? await this.customerRepo.findById(receivable.customerId)
      : null;
    const dispute = receivable
      ? await this.disputeRepo.findOpenDispute(receivable.id)
      : null;
    const invoice = receivable?.invoiceId
      ? await this.invoiceRepo.findById(receivable.invoiceId)
      : null;
    if (
      !receivable ||
      receivable.organizationId !== user.organizationId ||
      receivable.customerId !== input.customerId ||
      !customer ||
      customer.organizationId !== user.organizationId ||
      !customer.email.trim() ||
      dispute ||
      ![ReceivableStatus.OPEN, ReceivableStatus.PARTIALLY_PAID].includes(
        receivable.status,
      ) ||
      receivable.remainingAmount <= 0
    )
      throw new AppError(
        ErrorCode.CONFLICT,
        'Khoản phải thu đã thay đổi hoặc không còn đủ điều kiện.',
        { reason: 'GUIDED_FACTS_CHANGED' },
      );
    await this.dataSource.transaction((manager) =>
      this.planLimitService.enforceCopilotGuidedDraftLimit(manager),
    );
    const requestedStyle = {
      tone: input.tone ?? null,
      language: input.language ?? null,
    };
    const draftChoice = splitDraftChoice(
      requestedStyle,
      input.organizationDefaultFields,
    );
    const memoryBlock = renderCopilotMemoryBlock(
      await this.listCopilotMemories.execute(),
      receivable.customerId,
    );
    // Ưu tiên thấp đứng trước: mặc định tổ chức, rồi ghi nhớ của người dùng.
    const referenceNotes = [
      renderOrganizationDefaultNote(draftChoice.organizationDefault),
      memoryBlock,
    ].filter(Boolean);
    const startedAt = Date.now();
    const response = await this.aiProvider.createChatCompletion(
      [
        {
          role: 'system',
          content:
            'Write a payment reminder email using only the supplied facts. Return the required recordGuidedDraft tool call.',
        },
        ...referenceNotes.map((content) => ({
          role: 'system' as const,
          content,
        })),
        {
          role: 'user',
          content: JSON.stringify({
            customerName: customer.name,
            customerEmail: customer.email,
            invoiceNumber:
              invoice?.organizationId === user.organizationId
                ? invoice.invoiceNumber
                : null,
            remainingAmount: receivable.remainingAmount,
            dueDate: receivable.dueDate.toISOString().slice(0, 10),
            tone: draftChoice.user.tone,
            language: draftChoice.user.language,
          }),
        },
      ],
      [memoryBlock ? GUIDED_TOOL_WITH_STYLE : GUIDED_TOOL],
      { toolChoice: 'required', maxOutputTokens: 4096 },
    );
    await this.usageLogRepo.log({
      conversationId: input.conversationId,
      model: process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini',
      promptVersion: 'copilot-guided-draft-v1',
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      latencyMs: Date.now() - startedAt,
      toolCallsCount: response.toolCalls.length,
      isError: false,
    });
    const toolCall = response.toolCalls.find(
      (call) => call.name === GUIDED_TOOL.name,
    );
    const subject =
      typeof toolCall?.arguments.subject === 'string'
        ? toolCall.arguments.subject
        : '';
    const bodyHtml =
      typeof toolCall?.arguments.bodyHtml === 'string'
        ? toolCall.arguments.bodyHtml
        : '';
    if (!subject || !bodyHtml)
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Copilot không tạo được bản nháp hợp lệ.',
      );
    const writtenStyle = resolveWrittenStyle(
      requestedStyle,
      input.organizationDefaultFields,
      toolCall?.arguments ?? {},
      Boolean(memoryBlock),
    );
    let action:
      | Awaited<ReturnType<ICopilotPendingActionRepository['create']>>
      | undefined;
    const runWrite: RunWrite = (write) =>
      this.dataSource.transaction((manager) => write(manager));
    const draft = await this.draftTool.execute(
      {
        receivableId: input.receivableId,
        subject,
        bodyHtml,
        ...writtenStyle,
      },
      user.organizationId,
      user.userId,
      runWrite,
      async (draft, manager) => {
        action = await this.pendingRepo.create(
          input.conversationId,
          {
            draftId: draft.draftId,
            receivableId: input.receivableId,
            flowId: input.flowId,
            customerName: customer.name,
            snapshot: {
              organizationId: user.organizationId,
              receivableId: input.receivableId,
              customerEmail: customer.email,
              invoiceNumber:
                invoice?.organizationId === user.organizationId
                  ? invoice.invoiceNumber
                  : null,
              dueDate: receivable.dueDate.toISOString(),
              receivableStatus: receivable.status,
              remainingAmount: receivable.remainingAmount,
              hasOpenDispute: Boolean(dispute),
            },
          },
          manager,
        );
        await this.conversationRepo.appendGuidedEvent(
          {
            conversationId: input.conversationId,
            role: 'GUIDED',
            content: '',
            toolCalls: null,
            guidedEvent: {
              flowId: input.flowId,
              step: 'DRAFT_CREATED',
              status: 'ACTIVE',
              customerName: customer.name,
              remainingAmount: receivable.remainingAmount,
              dueDate: receivable.dueDate.toISOString(),
              ...writtenStyle,
              draftId: draft.draftId,
              receivableId: input.receivableId,
            },
            createdAt: new Date(),
          },
          manager,
        );
        await this.conversationRepo.appendGuidedEvent(
          {
            conversationId: input.conversationId,
            role: 'GUIDED',
            content: '',
            toolCalls: null,
            guidedEvent: {
              flowId: input.flowId,
              step: 'SEND_PROPOSED',
              status: 'ACTIVE',
              customerName: customer.name,
              invoiceNumber:
                invoice?.organizationId === user.organizationId
                  ? invoice.invoiceNumber
                  : null,
              remainingAmount: receivable.remainingAmount,
              dueDate: receivable.dueDate.toISOString(),
              ...writtenStyle,
              draftId: draft.draftId,
              receivableId: input.receivableId,
            },
            createdAt: new Date(),
          },
          manager,
        );
      },
    );
    if (!action) throw new Error('The guided draft write runner did not run.');
    return {
      message: {
        id: randomUUID(),
        organizationId: user.organizationId,
        conversationId: input.conversationId,
        role: 'ASSISTANT' as const,
        content: 'Đã tạo bản nháp nhắc thanh toán.',
        toolCalls: [
          {
            id: randomUUID(),
            name: DraftReminderEmailTool.NAME,
            input: {},
            output: draft,
          },
        ],
        createdAt: new Date(),
      },
      pendingAction: action,
    };
  }
}
