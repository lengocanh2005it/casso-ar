import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  AI_CHAT_PROVIDER,
  type AIChatCompletionResult,
  type AIChatMessage,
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
  COPILOT_DRAFT_REPOSITORY,
  type ICopilotDraftRepository,
} from './draft-repository.port';
import { findMutableDraft } from './find-mutable-draft';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type ICopilotPendingActionRepository,
} from './pending-action-repository.port';
import { sanitizeEmailHtml } from './sanitize-email-html';
import {
  MAX_BODY_HTML_LENGTH,
  MAX_SUBJECT_LENGTH,
} from './tools/draft-reminder-email.tool';

export const REGENERATE_DRAFT_PROMPT_VERSION = 'copilot-draft-regenerate-v1';
const REGENERATE_TIMEOUT_MS = 15_000;
const REGENERATE_TOOL_NAME = 'recordRegeneratedDraft';

const REGENERATE_TOOL = {
  name: REGENERATE_TOOL_NAME,
  description:
    'Record a regenerated reminder email draft (subject and HTML body) for the given receivable facts.',
  parameters: {
    type: 'object',
    properties: {
      subject: { type: 'string', maxLength: MAX_SUBJECT_LENGTH },
      bodyHtml: { type: 'string', maxLength: MAX_BODY_HTML_LENGTH },
    },
    required: ['subject', 'bodyHtml'],
    additionalProperties: false,
  },
};

const TONE_GUIDANCE: Record<DraftTone, string> = {
  [DraftTone.POLITE]:
    'Polite and professional: respectful greeting, state the debt and due date clearly, close with thanks and a request to respond.',
  [DraftTone.FIRM]:
    'Firm and clear: state the exact remaining amount and due date and explicitly ask for payment or a concrete response by the due date. Never threaten legal action, never invent fees, penalties, discounts or consequences, and never use shaming language.',
  [DraftTone.FRIENDLY]:
    'Friendly and warm with a welcoming opening, while staying professional and respectful about the amount and due date. Never overly casual.',
};

export interface RegenerateCopilotDraftInput {
  id: string;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
}

export interface CopilotDraftRegeneration {
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

function asArguments(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return input as Record<string, unknown>;
}

function formatAmount(amount: number): string {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatDueDateDisplay(dueDate: Date): string {
  const day = String(dueDate.getUTCDate()).padStart(2, '0');
  const month = String(dueDate.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${dueDate.getUTCFullYear()}`;
}

@Injectable()
export class RegenerateCopilotDraftUseCase {
  private readonly logger = new Logger(RegenerateCopilotDraftUseCase.name);

  constructor(
    @Inject(COPILOT_DRAFT_REPOSITORY)
    private readonly draftRepo: ICopilotDraftRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo: IInvoiceRepository,
    @Inject(AI_CHAT_PROVIDER)
    private readonly aiProvider: IAIChatProvider,
    @Inject(AI_USAGE_LOG_REPOSITORY)
    private readonly usageLogRepo: IAIUsageLogRepository,
    private readonly planLimitService: PlanLimitService,
    private readonly tenantContext: TenantContextService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  private async callProvider(
    messages: AIChatMessage[],
  ): Promise<AIChatCompletionResult> {
    const controller = new AbortController();
    const providerPromise = this.aiProvider.createChatCompletion(
      messages,
      [REGENERATE_TOOL],
      {
        signal: controller.signal,
        toolChoice: 'required',
        maxOutputTokens: 4096,
      },
    );
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        reject(new Error('Draft regeneration timed out'));
      }, REGENERATE_TIMEOUT_MS);
    });
    try {
      return await Promise.race([providerPromise, timeoutPromise]);
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  private async logUsage(
    conversationId: string,
    result: AIChatCompletionResult | null,
    latencyMs: number,
    isError: boolean,
  ): Promise<void> {
    try {
      await this.usageLogRepo.log({
        conversationId,
        model: process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini',
        promptVersion: REGENERATE_DRAFT_PROMPT_VERSION,
        inputTokens: result?.inputTokens ?? null,
        outputTokens: result?.outputTokens ?? null,
        latencyMs,
        toolCallsCount: result?.toolCalls.length ?? 0,
        isError,
      });
    } catch {
      // Usage logging is best-effort; it must not fail regeneration.
    }
  }

  async execute(
    input: RegenerateCopilotDraftInput,
  ): Promise<CopilotDraftRegeneration> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }

    const { draft } = await findMutableDraft(
      input.id,
      user.userId,
      this.draftRepo,
      this.pendingActionRepo,
    );
    const tone = input.tone !== undefined ? input.tone : (draft.tone ?? null);
    const language =
      input.language !== undefined ? input.language : (draft.language ?? null);

    await this.dataSource.transaction((manager) =>
      this.planLimitService.enforceCopilotChatLimit(manager),
    );

    const receivable = await this.receivableRepo.findById(draft.receivableId);
    if (!receivable) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy khoản phải thu của bản nháp này.',
      );
    }
    if (receivable.organizationId !== user.organizationId) {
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
    if (customer.organizationId !== user.organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Khách hàng không thuộc tổ chức hiện tại.',
      );
    }
    const invoice = receivable.invoiceId
      ? await this.invoiceRepo.findById(receivable.invoiceId)
      : null;
    const invoiceNumber =
      invoice && invoice.organizationId === user.organizationId
        ? invoice.invoiceNumber
        : null;

    const remainingAmount = receivable.remainingAmount;
    const dueDateIso = receivable.dueDate.toISOString().slice(0, 10);
    const dueDateDisplay = formatDueDateDisplay(receivable.dueDate);
    const toneGuidance = tone ? TONE_GUIDANCE[tone] : null;
    const languageGuidance =
      language === DraftLanguage.EN
        ? 'Write the subject and body entirely in English. Keep the amount formatted with Vietnamese thousand separators followed by VND.'
        : 'Write the subject and body entirely in Vietnamese.';
    const systemPrompt = [
      'You rewrite a payment reminder email draft using only the receivable facts provided.',
      'Use the exact remaining amount and due date from the facts in the body; never invent figures, fees, discounts or deadlines.',
      'Keep the subject within 200 characters and the body within 20000 characters of simple HTML (paragraphs, line breaks, strong/em, lists).',
      languageGuidance,
      ...(toneGuidance ? [toneGuidance] : []),
    ].join(' ');

    const startedAt = Date.now();
    try {
      const response = await this.callProvider([
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify({
            customerName: customer.name,
            invoiceNumber,
            remainingAmount,
            remainingAmountFormatted: `${formatAmount(remainingAmount)} VNĐ`,
            dueDateIso,
            dueDateDisplay,
            tone,
            language,
          }),
        },
      ]);
      await this.logUsage(draft.id, response, Date.now() - startedAt, false);

      const call = response.toolCalls.find(
        (toolCall) => toolCall.name === REGENERATE_TOOL_NAME,
      );
      const args = call ? asArguments(call.arguments) : {};
      const rawSubject = typeof args.subject === 'string' ? args.subject : '';
      const rawBody = typeof args.bodyHtml === 'string' ? args.bodyHtml : '';
      const subject = rawSubject
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const bodyHtml = sanitizeEmailHtml(rawBody);
      const plainText = `${subject} ${bodyHtml.replace(/<[^>]*>/g, ' ')}`;
      const amountOk = plainText
        .replace(/\D/g, '')
        .includes(String(remainingAmount));
      const dueOk =
        plainText.includes(dueDateIso) || plainText.includes(dueDateDisplay);
      if (
        !call ||
        !subject ||
        subject.length > MAX_SUBJECT_LENGTH ||
        !bodyHtml ||
        bodyHtml.length > MAX_BODY_HTML_LENGTH ||
        !amountOk ||
        !dueOk
      ) {
        throw new AppError(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Không tạo lại được bản nháp với số liệu chính xác. Vui lòng thử lại.',
        );
      }
      return { subject, bodyHtml, tone, language };
    } catch (error) {
      await this.logUsage(draft.id, null, Date.now() - startedAt, true);
      this.logger.warn({
        message: 'Copilot draft regeneration failed',
        conversationId: draft.id,
        organizationId: user.organizationId,
        userId: user.userId,
        requestId: user.requestId,
        error: error instanceof Error ? error.stack : String(error),
      });
      if (error instanceof AppError) throw error;
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Không tạo lại được bản nháp. Vui lòng thử lại.',
      );
    }
  }
}
