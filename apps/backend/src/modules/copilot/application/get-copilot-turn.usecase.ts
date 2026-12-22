import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  type CopilotTurnViewStatus,
  copilotTurnView,
  MAX_COPILOT_TURN_AUTO_RESUMES,
} from '../domain/copilot-turn';
import { currentCopilotTurnOwner } from './copilot-turn-access';
import {
  COPILOT_TURN_REPOSITORY,
  type ICopilotTurnRepository,
} from './copilot-turn-repository.port';

export interface CopilotTurnState {
  turnKey: string;
  status: CopilotTurnViewStatus;
  errorCode: string | null;
  canAutoResume: boolean;
}

@Injectable()
export class GetCopilotTurnUseCase {
  constructor(
    @Inject(COPILOT_TURN_REPOSITORY)
    private readonly turns: ICopilotTurnRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  /** Turn mới nhất của hội thoại; null khi không có (hoặc không phải của mình). */
  async execute(conversationId: string): Promise<CopilotTurnState | null> {
    const { owner } = currentCopilotTurnOwner(
      this.tenantContext,
      conversationId,
    );
    const found = await this.turns.findLatest(owner);
    if (!found) return null;
    const { turn, now } = found;
    const status = copilotTurnView(turn, now);
    return {
      turnKey: turn.turnKey,
      status,
      errorCode: turn.errorCode,
      canAutoResume:
        status === 'CRASHED' &&
        turn.autoResumeCount < MAX_COPILOT_TURN_AUTO_RESUMES,
    };
  }
}
