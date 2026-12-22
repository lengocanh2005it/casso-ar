import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { currentCopilotTurnOwner } from './copilot-turn-access';
import { CopilotTurnRegistry } from './copilot-turn-registry';
import {
  COPILOT_TURN_REPOSITORY,
  type ICopilotTurnRepository,
} from './copilot-turn-repository.port';

@Injectable()
export class StopCopilotTurnUseCase {
  constructor(
    private readonly registry: CopilotTurnRegistry,
    @Inject(COPILOT_TURN_REPOSITORY)
    private readonly turns: ICopilotTurnRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  /** true khi có gì đó được dừng: ở process này hoặc trên dòng turn. */
  async execute(conversationId: string, turnKey: string): Promise<boolean> {
    const { owner } = currentCopilotTurnOwner(
      this.tenantContext,
      conversationId,
    );
    // Ngắt ngay tại chỗ trước, không chờ heartbeat đọc dòng turn.
    const here = this.registry.stop({ ...owner, turnKey });
    const stored = await this.turns.requestStop(owner, turnKey);
    return here || stored;
  }
}
