import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { copilotTurnView } from '../domain/copilot-turn';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type CopilotMessageRecord,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import {
  copilotTurnConflict,
  copilotTurnNotFound,
  currentCopilotTurnOwner,
} from './copilot-turn-access';
import {
  COPILOT_TURN_REPOSITORY,
  type ICopilotTurnRepository,
} from './copilot-turn-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type CopilotPendingAction,
  type ICopilotPendingActionRepository,
} from './pending-action-repository.port';
import { PrepareBatchReminderDraftsTool } from './tools/prepare-batch-reminder-drafts.tool';
import { SendReminderEmailTool } from './tools/send-reminder-email.tool';

export interface StoredCopilotTurnResult {
  message: CopilotMessageRecord;
  pendingAction: CopilotPendingAction | null;
  pendingActions: CopilotPendingAction[];
}

@Injectable()
export class ReplayCopilotTurnUseCase {
  constructor(
    @Inject(COPILOT_TURN_REPOSITORY)
    private readonly turns: ICopilotTurnRepository,
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversations: ICopilotConversationRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActions: ICopilotPendingActionRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  /**
   * Kết quả đã lưu của một turn đã xong; null khi turn bị dừng trước khi có
   * câu trả lời. Không chạy gì và không claim: mọi trạng thái khác bị từ chối.
   */
  async execute(
    conversationId: string,
    turnKey: string,
  ): Promise<StoredCopilotTurnResult | null> {
    const { owner } = currentCopilotTurnOwner(
      this.tenantContext,
      conversationId,
    );
    const found = await this.turns.findByKey(owner, turnKey);
    if (!found) throw copilotTurnNotFound();

    switch (copilotTurnView(found.turn, found.now)) {
      case 'COMPLETED':
      case 'STOPPED':
        break;
      case 'RUNNING':
        throw copilotTurnConflict('TURN_RUNNING');
      case 'CRASHED':
      case 'FAILED':
        throw copilotTurnConflict('TURN_NEEDS_USER');
      case 'EXPIRED':
        throw copilotTurnConflict('TURN_EXPIRED');
      case 'CANCELLED':
        throw copilotTurnConflict('TURN_CANCELLED');
    }

    const { assistantMessageId } = found.turn;
    if (!assistantMessageId) return null;
    const message = await this.conversations.findMessage(
      conversationId,
      assistantMessageId,
    );
    return message
      ? { message, ...(await this.pendingActionsOf(message)) }
      : null;
  }

  // Cùng quy tắc với lúc turn kết thúc: đề xuất gửi đứng một mình, không thì
  // trả cả lô nháp theo đúng thứ tự đã soạn.
  private async pendingActionsOf(message: CopilotMessageRecord): Promise<{
    pendingAction: CopilotPendingAction | null;
    pendingActions: CopilotPendingAction[];
  }> {
    const calls = message.toolCalls ?? [];
    // Lời gọi gửi bị chặn thành đề xuất thì không có output.
    const send = calls.find(
      (call) => call.name === SendReminderEmailTool.NAME && call.output == null,
    );
    const draftId = (send?.input as { draftId?: unknown } | undefined)?.draftId;
    if (typeof draftId === 'string') {
      const action = (
        await this.pendingActions.findLatestForDraftIds([draftId])
      ).get(draftId);
      if (action) return { pendingAction: action, pendingActions: [action] };
    }

    const ids = calls
      .filter((call) => call.name === PrepareBatchReminderDraftsTool.NAME)
      .flatMap((call) => {
        const items = (call.output as { items?: unknown } | null)?.items;
        return Array.isArray(items)
          ? items.flatMap((item: { pendingActionId?: unknown }) =>
              typeof item.pendingActionId === 'string'
                ? [item.pendingActionId]
                : [],
            )
          : [];
      });
    if (ids.length === 0) return { pendingAction: null, pendingActions: [] };
    const byId = new Map(
      (await this.pendingActions.findByIds(ids)).map((a) => [a.id, a]),
    );
    return {
      pendingAction: null,
      pendingActions: ids.flatMap((id) => byId.get(id) ?? []),
    };
  }
}
