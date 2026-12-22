import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { CopilotTurn } from '../domain/copilot-turn';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import type { CopilotChatInput } from './copilot-chat.usecase';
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
  ReplayCopilotTurnUseCase,
  type StoredCopilotTurnResult,
} from './replay-copilot-turn.usecase';

export type ContinueCopilotTurnResult =
  | { kind: 'run'; turn: CopilotTurn; input: CopilotChatInput }
  | { kind: 'finished'; result: StoredCopilotTurnResult | null };

@Injectable()
export class ContinueCopilotTurnUseCase {
  constructor(
    @Inject(COPILOT_TURN_REPOSITORY)
    private readonly turns: ICopilotTurnRepository,
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversations: ICopilotConversationRepository,
    private readonly replay: ReplayCopilotTurnUseCase,
    private readonly tenantContext: TenantContextService,
  ) {}

  /**
   * "Tiếp tục" (rerun=false) claim turn đang dở; "Chạy lại" (rerun=true) làm
   * lại turn đã hết hạn. Không lưu câu hỏi và không đụng quota.
   */
  async execute(request: {
    conversationId: string;
    turnKey: string;
    rerun: boolean;
    manual: boolean;
  }): Promise<ContinueCopilotTurnResult> {
    const { conversationId, turnKey, rerun, manual } = request;
    const { owner, role } = currentCopilotTurnOwner(
      this.tenantContext,
      conversationId,
    );
    const claim = rerun
      ? await this.turns.restart(owner, turnKey, { role })
      : await this.turns.claim(owner, turnKey, { manual, role });

    switch (claim.kind) {
      case 'CLAIMED':
        return this.run(claim.turn);
      case 'FINISHED':
        return {
          kind: 'finished',
          result: await this.replay.execute(conversationId, turnKey),
        };
      case 'NOT_FOUND':
        throw copilotTurnNotFound();
      default:
        throw copilotTurnConflict(`TURN_${claim.kind}`);
    }
  }

  private async run(turn: CopilotTurn): Promise<ContinueCopilotTurnResult> {
    const question = await this.conversations.findMessage(
      turn.conversationId,
      turn.userMessageId,
    );
    if (!question) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Không tìm thấy câu hỏi.');
    }
    return {
      kind: 'run',
      turn,
      input: {
        conversationId: turn.conversationId,
        userMessage: question.content,
        tone: turn.draftChoice?.tone ?? null,
        language: turn.draftChoice?.language ?? null,
        organizationDefaultFields:
          turn.draftChoice?.organizationDefaultFields ?? [],
      },
    };
  }
}
