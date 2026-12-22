import { Permission, ROLE_PERMISSIONS } from '@casso-ar/shared-types';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-user';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { PermissionGuard } from '../../../common/rbac/permission.guard';
import { RequirePermission } from '../../../common/rbac/require-permission.decorator';
import { ApiErrorResponse } from '../../../common/swagger/api-error-response.decorator';
import { ApiIdempotencyKey } from '../../../common/swagger/api-idempotency-key.decorator';
import { successResponseSchema } from '../../../common/swagger/success-response-schema';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { BatchConfirmPendingActionsUseCase } from '../application/batch-confirm-pending-actions.usecase';
import { CancelPendingActionUseCase } from '../application/cancel-pending-action.usecase';
import { ConfirmPendingActionUseCase } from '../application/confirm-pending-action.usecase';
import { CopilotChatUseCase } from '../application/copilot-chat.usecase';
import { CopilotTurnRegistry } from '../application/copilot-turn-registry';
import { CreateGuidedReminderDraftUseCase } from '../application/create-guided-reminder-draft.usecase';
import { DeleteCopilotDraftUseCase } from '../application/delete-copilot-draft.usecase';
import { GetCopilotAttentionCardsUseCase } from '../application/get-copilot-attention-cards.usecase';
import { GetCopilotConversationMessagesUseCase } from '../application/get-copilot-conversation-messages.usecase';
import { GetCopilotSettingsUseCase } from '../application/get-copilot-settings.usecase';
import { GetCopilotUsageUseCase } from '../application/get-copilot-usage.usecase';
import { ListCopilotConversationsUseCase } from '../application/list-copilot-conversations.usecase';
import { ListCopilotDraftsUseCase } from '../application/list-copilot-drafts.usecase';
import { ListGuidedCustomersUseCase } from '../application/list-guided-customers.usecase';
import { ListGuidedReceivablesUseCase } from '../application/list-guided-receivables.usecase';
import { ListPinnedPromptsUseCase } from '../application/list-pinned-prompts.usecase';
import { PinCopilotPromptUseCase } from '../application/pin-copilot-prompt.usecase';
import { RecordGuidedEventUseCase } from '../application/record-guided-event.usecase';
import { RegenerateCopilotDraftUseCase } from '../application/regenerate-copilot-draft.usecase';
import { ReopenCopilotDraftUseCase } from '../application/reopen-copilot-draft.usecase';
import { UnpinCopilotPromptUseCase } from '../application/unpin-copilot-prompt.usecase';
import { UpdateCopilotDraftUseCase } from '../application/update-copilot-draft.usecase';
import { UpdateCopilotSettingsUseCase } from '../application/update-copilot-settings.usecase';
import { CopilotRateLimitGuard } from './copilot-rate-limit.guard';
import {
  BatchConfirmActionsDto,
  BatchConfirmPendingActionsResponseDto,
} from './dto/batch-confirm-actions.dto';
import {
  CopilotAttentionCardDto,
  toCopilotAttentionCardDto,
} from './dto/copilot-attention-card.dto';
import { CopilotConversationsQueryDto } from './dto/copilot-conversations-query.dto';
import { CopilotDraftsQueryDto } from './dto/copilot-drafts-query.dto';
import {
  CopilotChatResponseDto,
  CopilotConversationMessagesDto,
  CopilotConversationsPageDto,
  CopilotDraftDto,
  CopilotDraftsPageDto,
  CopilotMessageDto,
  CopilotPendingActionDto,
  CopilotUsageResponseDto,
  RegenerateCopilotDraftResponseDto,
  ReopenCopilotDraftResponseDto,
  toCopilotConversationMessagesDto,
  toCopilotConversationsPageResponse,
  toCopilotDraftDto,
  toCopilotDraftsPageResponse,
  toCopilotMessageDto,
  toCopilotPendingActionDto,
} from './dto/copilot-response.dto';
import {
  CopilotSettingsResponseDto,
  UpdateCopilotSettingsDto,
} from './dto/copilot-settings.dto';
import {
  CreateGuidedDraftDto,
  GuidedReminderPageDto,
  RecordGuidedEventDto,
} from './dto/guided-reminder.dto';
import { GuidedReminderQueryDto } from './dto/guided-reminder-query.dto';
import {
  PinCopilotPromptDto,
  PinnedPromptResponseDto,
  PinnedPromptsResponseDto,
} from './dto/pinned-prompt.dto';
import { PostCopilotMessageDto } from './dto/post-copilot-message.dto';
import { RegenerateCopilotDraftDto } from './dto/regenerate-copilot-draft.dto';
import {
  StopCopilotTurnDto,
  StopCopilotTurnResponseDto,
} from './dto/stop-copilot-turn.dto';
import { UpdateCopilotDraftDto } from './dto/update-copilot-draft.dto';

@ApiTags('copilot')
@Controller('copilot')
@UseGuards(JwtAuthGuard, PermissionGuard)
export class CopilotController {
  constructor(
    private readonly copilotChatUseCase: CopilotChatUseCase,
    private readonly confirmPendingActionUseCase: ConfirmPendingActionUseCase,
    private readonly cancelPendingActionUseCase: CancelPendingActionUseCase,
    private readonly getCopilotUsageUseCase: GetCopilotUsageUseCase,
    private readonly listCopilotDraftsUseCase: ListCopilotDraftsUseCase,
    private readonly reopenCopilotDraftUseCase: ReopenCopilotDraftUseCase,
    private readonly updateCopilotDraftUseCase: UpdateCopilotDraftUseCase,
    private readonly deleteCopilotDraftUseCase: DeleteCopilotDraftUseCase,
    private readonly listCopilotConversationsUseCase: ListCopilotConversationsUseCase,
    private readonly getCopilotConversationMessagesUseCase: GetCopilotConversationMessagesUseCase,
    private readonly idempotency: IdempotencyService,
    private readonly regenerateCopilotDraftUseCase: RegenerateCopilotDraftUseCase,
    private readonly getCopilotSettingsUseCase: GetCopilotSettingsUseCase,
    private readonly updateCopilotSettingsUseCase: UpdateCopilotSettingsUseCase,
    private readonly listPinnedPromptsUseCase: ListPinnedPromptsUseCase,
    private readonly pinCopilotPromptUseCase: PinCopilotPromptUseCase,
    private readonly unpinCopilotPromptUseCase: UnpinCopilotPromptUseCase,
    private readonly turnRegistry: CopilotTurnRegistry,
    @Optional()
    private readonly listGuidedCustomersUseCase?: ListGuidedCustomersUseCase,
    @Optional()
    private readonly listGuidedReceivablesUseCase?: ListGuidedReceivablesUseCase,
    @Optional()
    private readonly recordGuidedEventUseCase?: RecordGuidedEventUseCase,
    @Optional()
    private readonly createGuidedReminderDraftUseCase?: CreateGuidedReminderDraftUseCase,
    @Optional()
    private readonly batchConfirmPendingActionsUseCase?: BatchConfirmPendingActionsUseCase,
    @Optional()
    private readonly getCopilotAttentionCardsUseCase?: GetCopilotAttentionCardsUseCase,
    @Optional()
    private readonly tenantContext?: TenantContextService,
  ) {}

  // Suggestion chips must only offer what this user can actually do: a
  // drafting chip for a role without the reminder permission would dead-end,
  // because the draft tool is not registered for it.
  private canSendReminders(): boolean {
    const role = this.tenantContext?.getCurrentUser()?.role;
    return role
      ? ROLE_PERMISSIONS[role].includes(Permission.REMINDER_SEND_MANUAL)
      : false;
  }

  @Get('guided/customers')
  @ApiOperation({ summary: 'List customers eligible for guided reminders' })
  @ApiOkResponse({ type: GuidedReminderPageDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async guidedCustomers(@Query() query: GuidedReminderQueryDto) {
    if (!this.listGuidedCustomersUseCase)
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Guided reminder chưa được cấu hình.',
      );
    return this.listGuidedCustomersUseCase.execute(query);
  }

  @Get('guided/customers/:customerId/receivables')
  @ApiOperation({ summary: 'List receivables eligible for a guided reminder' })
  @ApiOkResponse({ type: GuidedReminderPageDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async guidedReceivables(
    @Param('customerId') customerId: string,
    @Query() query: GuidedReminderQueryDto,
  ) {
    if (!this.listGuidedReceivablesUseCase)
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Guided reminder chưa được cấu hình.',
      );
    return this.listGuidedReceivablesUseCase.execute({ customerId, ...query });
  }

  @Post('conversations/:id/guided-events')
  @ApiOperation({ summary: 'Record a Copilot guided reminder step' })
  @ApiCreatedResponse({ type: CopilotMessageDto })
  @ApiIdempotencyKey()
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async guidedEvent(
    @Param('id') conversationId: string,
    @Body() dto: RecordGuidedEventDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.idempotency.execute(
      `POST /copilot/conversations/${conversationId}/guided-events`,
      key,
      dto,
      async () => {
        if (!this.recordGuidedEventUseCase)
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Guided reminder chưa được cấu hình.',
          );
        return toCopilotMessageDto(
          await this.recordGuidedEventUseCase.execute(conversationId, {
            ...dto,
            step: dto.step,
            status: 'ACTIVE',
          }),
          this.canSendReminders(),
        );
      },
    );
  }

  @Post('conversations/:id/guided-draft')
  @ApiOperation({
    summary: 'Create a guided Copilot reminder draft and send proposal',
  })
  @ApiCreatedResponse({ type: CopilotChatResponseDto })
  @ApiIdempotencyKey()
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.CONFLICT,
    ErrorCode.PLAN_LIMIT_EXCEEDED,
    ErrorCode.INTERNAL_SERVER_ERROR,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async guidedDraft(
    @Param('id') conversationId: string,
    @Body() dto: CreateGuidedDraftDto,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.idempotency.execute(
      `POST /copilot/conversations/${conversationId}/guided-draft`,
      key,
      dto,
      async () => {
        if (!this.createGuidedReminderDraftUseCase)
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Guided reminder chưa được cấu hình.',
          );
        const result = await this.createGuidedReminderDraftUseCase.execute({
          conversationId,
          ...dto,
        });
        const pendingAction = toCopilotPendingActionDto(result.pendingAction);
        return {
          message: toCopilotMessageDto(result.message, this.canSendReminders()),
          pendingAction,
          pendingActions: [pendingAction],
        };
      },
    );
  }

  @Get('attention-cards/exception-queue')
  @ApiOperation({
    summary: 'Copilot welcome card: Exception Queue transfers awaiting review',
  })
  @ApiOkResponse({ type: CopilotAttentionCardDto })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.INTERNAL_SERVER_ERROR,
  )
  @RequirePermission(Permission.PAYMENT_ALLOCATE)
  async attentionExceptionCard() {
    const card =
      await this.requireAttentionCardsUseCase().getExceptionQueueCard();
    if (!card)
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền xem Exception Queue.',
      );
    return toCopilotAttentionCardDto(card);
  }

  @Get('attention-cards/largest-overdue')
  @ApiOperation({
    summary: 'Copilot welcome card: largest overdue receivable',
  })
  @ApiOkResponse({ type: CopilotAttentionCardDto })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.INTERNAL_SERVER_ERROR,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async attentionLargestOverdueCard() {
    const card =
      await this.requireAttentionCardsUseCase().getLargestOverdueCard();
    return toCopilotAttentionCardDto(card);
  }

  @Get('attention-cards/top-risk')
  @ApiOperation({
    summary: 'Copilot welcome card: highest-risk receivable',
  })
  @ApiOkResponse({ type: CopilotAttentionCardDto })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.INTERNAL_SERVER_ERROR,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async attentionTopRiskCard() {
    const card = await this.requireAttentionCardsUseCase().getTopRiskCard();
    return toCopilotAttentionCardDto(card);
  }

  private requireAttentionCardsUseCase(): GetCopilotAttentionCardsUseCase {
    if (!this.getCopilotAttentionCardsUseCase)
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'Thẻ việc cần xử lý chưa được cấu hình.',
      );
    return this.getCopilotAttentionCardsUseCase;
  }

  @Get('usage')
  @ApiOperation({ summary: 'Get Copilot usage against the plan limit' })
  @ApiOkResponse({ type: CopilotUsageResponseDto })
  @ApiErrorResponse(ErrorCode.UNAUTHORIZED, ErrorCode.FORBIDDEN)
  @RequirePermission(Permission.RECEIVABLE_READ)
  async usage() {
    return this.getCopilotUsageUseCase.execute();
  }

  @Get('settings')
  @ApiOperation({ summary: "Get the organization's Copilot draft defaults" })
  @ApiOkResponse({ type: CopilotSettingsResponseDto })
  @ApiErrorResponse(ErrorCode.UNAUTHORIZED, ErrorCode.FORBIDDEN)
  @RequirePermission(Permission.RECEIVABLE_READ)
  async getSettings(): Promise<CopilotSettingsResponseDto> {
    const settings = await this.getCopilotSettingsUseCase.execute();
    return {
      defaultTone: settings.defaultTone,
      defaultLanguage: settings.defaultLanguage,
    };
  }

  @Patch('settings')
  @ApiOperation({ summary: "Update the organization's Copilot draft defaults" })
  @ApiIdempotencyKey()
  @ApiOkResponse({ type: CopilotSettingsResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.OPTIMISTIC_LOCK_CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_POLICY_WRITE)
  async updateSettings(
    @Body() dto: UpdateCopilotSettingsDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CopilotSettingsResponseDto> {
    return this.idempotency.execute(
      'PATCH /copilot/settings',
      idempotencyKey,
      dto,
      async () => {
        const settings = await this.updateCopilotSettingsUseCase.execute({
          defaultTone: dto.defaultTone,
          defaultLanguage: dto.defaultLanguage,
        });
        return {
          defaultTone: settings.defaultTone,
          defaultLanguage: settings.defaultLanguage,
        };
      },
    );
  }

  @Get('pinned-prompts')
  @ApiOperation({ summary: "List the current user's pinned prompts" })
  @ApiOkResponse({ type: PinnedPromptsResponseDto })
  @ApiErrorResponse(ErrorCode.UNAUTHORIZED, ErrorCode.FORBIDDEN)
  @RequirePermission(Permission.RECEIVABLE_READ)
  async listPinnedPrompts(): Promise<PinnedPromptsResponseDto> {
    const prompts = await this.listPinnedPromptsUseCase.execute();
    return {
      items: prompts.map((prompt) => ({
        id: prompt.id,
        content: prompt.content,
        createdAt: prompt.createdAt.toISOString(),
      })),
    };
  }

  @Post('pinned-prompts')
  @ApiOperation({ summary: 'Pin a sample prompt for the current user' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: PinnedPromptResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async pinPrompt(
    @Body() dto: PinCopilotPromptDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<PinnedPromptResponseDto> {
    return this.idempotency.execute(
      'POST /copilot/pinned-prompts',
      idempotencyKey,
      dto,
      async () => {
        const prompt = await this.pinCopilotPromptUseCase.execute(dto);
        return {
          id: prompt.id,
          content: prompt.content,
          createdAt: prompt.createdAt.toISOString(),
        };
      },
    );
  }

  @Delete('pinned-prompts/:id')
  @ApiOperation({ summary: 'Unpin a sample prompt for the current user' })
  @ApiIdempotencyKey()
  @ApiOkResponse({
    description: 'The pinned prompt was removed.',
    schema: { ...successResponseSchema(), required: ['success'] },
  })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async unpinPrompt(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'DELETE /copilot/pinned-prompts/:id',
      idempotencyKey,
      { id },
      async () => {
        await this.unpinCopilotPromptUseCase.execute(id);
        return { success: true };
      },
    );
  }

  @Get('drafts')
  @ApiOperation({ summary: 'List Copilot email drafts' })
  @ApiOkResponse({ type: CopilotDraftsPageDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async listDrafts(@Query() query: CopilotDraftsQueryDto) {
    const page = await this.listCopilotDraftsUseCase.execute(
      query.page,
      query.limit,
      query.status,
      query.search,
    );
    return toCopilotDraftsPageResponse(page);
  }

  @Post('drafts/:id/reopen')
  @ApiOperation({ summary: 'Reopen a Copilot draft into a conversation' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: ReopenCopilotDraftResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async reopenDraft(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'POST /copilot/drafts/:id/reopen',
      idempotencyKey,
      { id },
      async () => {
        const result = await this.reopenCopilotDraftUseCase.execute(id);
        return {
          conversationId: result.conversationId,
          pendingAction: toCopilotPendingActionDto(result.pendingAction),
        };
      },
    );
  }

  @Patch('drafts/:id')
  @ApiOperation({ summary: 'Update a Copilot email draft' })
  @ApiIdempotencyKey()
  @ApiOkResponse({ type: CopilotDraftDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async updateDraft(
    @Param('id') id: string,
    @Body() dto: UpdateCopilotDraftDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'PATCH /copilot/drafts/:id',
      idempotencyKey,
      { id, ...dto },
      async () =>
        toCopilotDraftDto(
          await this.updateCopilotDraftUseCase.execute({
            id,
            subject: dto.subject,
            bodyHtml: dto.bodyHtml,
            tone: dto.tone,
            language: dto.language,
          }),
        ),
    );
  }

  @Post('drafts/:id/regenerate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Regenerate a Copilot email draft proposal' })
  @ApiIdempotencyKey()
  @ApiOkResponse({ type: RegenerateCopilotDraftResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.CONFLICT,
    ErrorCode.PLAN_LIMIT_EXCEEDED,
    ErrorCode.INTERNAL_SERVER_ERROR,
    ErrorCode.RATE_LIMIT_EXCEEDED,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @UseGuards(CopilotRateLimitGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async regenerateDraft(
    @Param('id') id: string,
    @Body() dto: RegenerateCopilotDraftDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'POST /copilot/drafts/:id/regenerate',
      idempotencyKey,
      { id, ...dto },
      async () =>
        this.regenerateCopilotDraftUseCase.execute({
          id,
          tone: dto.tone,
          language: dto.language,
        }),
    );
  }

  @Delete('drafts/:id')
  @ApiOperation({ summary: 'Delete a Copilot email draft' })
  @ApiIdempotencyKey()
  @ApiOkResponse({
    description: 'The Copilot email draft was deleted.',
    schema: { ...successResponseSchema(), required: ['success'] },
  })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async deleteDraft(
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'DELETE /copilot/drafts/:id',
      idempotencyKey,
      { id },
      async () => {
        await this.deleteCopilotDraftUseCase.execute(id);
        return { success: true };
      },
    );
  }

  @Get('conversations')
  @ApiOperation({ summary: 'List Copilot conversations for the current user' })
  @ApiOkResponse({ type: CopilotConversationsPageDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async listConversations(@Query() query: CopilotConversationsQueryDto) {
    const page = await this.listCopilotConversationsUseCase.execute(
      query.page,
      query.limit,
      query.search,
    );
    return toCopilotConversationsPageResponse(page);
  }

  @Get('conversations/:id/messages')
  @ApiOperation({ summary: 'Get message history for a Copilot conversation' })
  @ApiOkResponse({ type: CopilotConversationMessagesDto })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async getConversationMessages(@Param('id') id: string) {
    const messages =
      await this.getCopilotConversationMessagesUseCase.execute(id);
    return toCopilotConversationMessagesDto(messages, this.canSendReminders());
  }

  @Post('conversations/:id/messages')
  @ApiOperation({ summary: 'Send a message to a Copilot conversation' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: CopilotChatResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.INTERNAL_SERVER_ERROR,
    ErrorCode.RATE_LIMIT_EXCEEDED,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @UseGuards(CopilotRateLimitGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermission(Permission.RECEIVABLE_READ)
  async postMessage(
    @Param('id') conversationId: string,
    @Body() dto: PostCopilotMessageDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<CopilotChatResponseDto> {
    return this.idempotency.execute(
      `POST /copilot/conversations/${conversationId}/messages`,
      idempotencyKey,
      dto,
      async () => {
        const result = await this.copilotChatUseCase.execute({
          conversationId,
          userMessage: dto.content,
          tone: dto.tone ?? null,
          language: dto.language ?? null,
          organizationDefaultFields: dto.organizationDefaultFields,
        });
        return {
          message: toCopilotMessageDto(result.message, this.canSendReminders()),
          pendingAction: result.pendingAction
            ? toCopilotPendingActionDto(result.pendingAction)
            : null,
          pendingActions: (result.pendingActions ?? []).map(
            toCopilotPendingActionDto,
          ),
        };
      },
    );
  }

  @Post('conversations/:id/messages/stream')
  @ApiOperation({
    summary:
      'Stream a message to a Copilot conversation over Server-Sent Events',
  })
  @ApiIdempotencyKey()
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.RATE_LIMIT_EXCEEDED,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
    ErrorCode.COPILOT_TIMEOUT,
  )
  @UseGuards(CopilotRateLimitGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @RequirePermission(Permission.RECEIVABLE_READ)
  async streamMessage(
    @Param('id') conversationId: string,
    @Body() dto: PostCopilotMessageDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: false }) response: Response,
  ): Promise<void> {
    const user = req.user as AuthenticatedUser;

    // Register the turn BEFORE the first idempotency.execute so an early
    // Stop is not lost. The release in `finally` cleans up on every exit.
    const turnKey = idempotencyKey ?? '';
    const { signal, release } = this.turnRegistry.register({
      organizationId: user.organizationId,
      userId: user.userId,
      conversationId,
      turnKey,
    });

    try {
      // Tier 1: persist the user's message. Thrown here (validation, plan
      // limit, forbidden) happens before any header is written, so it still
      // goes through the normal HttpExceptionFilter → JSON error response.
      await this.idempotency.execute(
        `POST /copilot/conversations/${conversationId}/messages/stream`,
        idempotencyKey,
        dto,
        () =>
          this.copilotChatUseCase.persistUserMessage(
            {
              conversationId,
              userMessage: dto.content,
              tone: dto.tone ?? null,
              language: dto.language ?? null,
            },
            { userId: user.userId, organizationId: user.organizationId },
          ),
      );

      // On Node 22 `req` is already closed once the JSON body is read, so
      // `req.on('close')` never fires on disconnect. `response.on('close')`
      // does. Disconnect only stops writing — it must NOT cancel the turn.
      // Initialise from `response.destroyed` because `close` may have fired
      // before we attached the listener (e.g. client left during the first
      // idempotency.execute).
      let disconnected = response.destroyed;
      if (!disconnected) {
        response.setHeader('Content-Type', 'text/event-stream');
        response.setHeader('Cache-Control', 'no-cache');
        response.setHeader('Connection', 'keep-alive');
        response.flushHeaders();
      }
      response.on('close', () => {
        disconnected = true;
      });

      const writeEvent = (type: string, data: unknown) => {
        if (disconnected) return;
        response.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      let payload: CopilotChatResponseDto | { stopped: true };
      try {
        // Tier 2: consume the model/tool loop and cache its final result under
        // the SAME idempotency key. A retry with that key skips this operation
        // entirely — no duplicate model call, no duplicate assistant message or
        // pending action — instead of re-running the whole turn like a bare
        // `for await` here would. AppError can't become an HTTP status anymore
        // once headers are flushed above, so it's caught below and turned into
        // an SSE `error` event instead of propagating out of the handler.
        payload = await this.idempotency.execute(
          `POST /copilot/conversations/${conversationId}/messages/stream:turn`,
          idempotencyKey,
          dto,
          async () => {
            for await (const event of this.copilotChatUseCase.executeStreaming(
              {
                conversationId,
                userMessage: dto.content,
                tone: dto.tone ?? null,
                language: dto.language ?? null,
                organizationDefaultFields: dto.organizationDefaultFields,
              },
              () => signal.aborted,
              signal,
            )) {
              if (event.type === 'done') {
                return {
                  message: toCopilotMessageDto(
                    event.message,
                    this.canSendReminders(),
                  ),
                  pendingAction: event.pendingAction
                    ? toCopilotPendingActionDto(event.pendingAction)
                    : null,
                  pendingActions: (event.pendingActions ?? []).map(
                    toCopilotPendingActionDto,
                  ),
                };
              }
              if (event.type === 'stopped') {
                // A stopped turn is a completed operation from the
                // idempotency perspective: the turn was intentionally
                // cancelled by the user, so store `{ stopped: true }` as
                // the result. A retry with the same key will replay this
                // stored result instead of re-running the model.
                return { stopped: true as const };
              }
              if (event.type === 'error') {
                throw new AppError(event.errorCode, event.message);
              }
              if (event.type === 'taken_over') {
                throw new AppError(
                  ErrorCode.CONFLICT,
                  'Lượt trả lời này đang được xử lý ở nơi khác.',
                );
              }
              writeEvent(event.type, { text: event.text });
            }
            throw new AppError(
              ErrorCode.INTERNAL_SERVER_ERROR,
              'Copilot stream kết thúc mà không có kết quả.',
            );
          },
        );
      } catch (error) {
        const errorCode =
          error instanceof AppError
            ? error.errorCode
            : ErrorCode.INTERNAL_SERVER_ERROR;
        const message =
          error instanceof AppError
            ? error.message
            : 'Copilot gặp lỗi không xác định.';
        writeEvent('error', { errorCode, message });
        if (!disconnected) response.end();
        return;
      }

      if ('stopped' in payload) {
        writeEvent('stopped', {});
      } else {
        writeEvent('done', payload);
      }
      if (!disconnected) response.end();
    } finally {
      release();
    }
  }

  @Post('conversations/:id/messages/stream/stop')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Stop a running streaming turn' })
  @ApiOkResponse({ type: StopCopilotTurnResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async stopStream(
    @Param('id') conversationId: string,
    @Body() dto: StopCopilotTurnDto,
    @Req() req: Request,
  ): Promise<StopCopilotTurnResponseDto> {
    const user = req.user as AuthenticatedUser;
    const stopped = this.turnRegistry.stop({
      organizationId: user.organizationId,
      userId: user.userId,
      conversationId,
      turnKey: dto.turnKey,
    });
    return { stopped };
  }

  @Post('actions/batch-confirm')
  @ApiOperation({ summary: 'Confirm a batch of pending Copilot actions' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: BatchConfirmPendingActionsResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.INTERNAL_SERVER_ERROR,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async batchConfirm(
    @Body() dto: BatchConfirmActionsDto,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    const user = req.user as AuthenticatedUser;
    return this.idempotency.execute(
      'POST /copilot/actions/batch-confirm',
      idempotencyKey,
      dto,
      async () => {
        if (!this.batchConfirmPendingActionsUseCase)
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Xác nhận gửi hàng loạt chưa được cấu hình.',
          );
        return this.batchConfirmPendingActionsUseCase.execute(
          dto.actionIds,
          user.userId,
        );
      },
    );
  }

  @Post('actions/:actionId/confirm')
  @ApiOperation({ summary: 'Confirm a pending Copilot action' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: CopilotPendingActionDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async confirm(
    @Param('actionId') actionId: string,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    const user = req.user as AuthenticatedUser;
    return this.idempotency.execute(
      'POST /copilot/actions/:id/confirm',
      idempotencyKey,
      { actionId },
      () => this.confirmPendingActionUseCase.execute(actionId, user.userId),
    );
  }

  @Post('actions/:actionId/cancel')
  @ApiOperation({ summary: 'Cancel a pending Copilot action' })
  @ApiIdempotencyKey()
  @ApiCreatedResponse({ type: CopilotPendingActionDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.CONFLICT,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.REMINDER_SEND_MANUAL)
  async cancel(
    @Param('actionId') actionId: string,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    const user = req.user as AuthenticatedUser;
    return this.idempotency.execute(
      'POST /copilot/actions/:id/cancel',
      idempotencyKey,
      { actionId },
      async () =>
        toCopilotPendingActionDto(
          await this.cancelPendingActionUseCase.execute(actionId, user.userId),
        ),
    );
  }
}
