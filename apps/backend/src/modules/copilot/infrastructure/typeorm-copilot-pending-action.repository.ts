import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';
import { In, Not, Repository } from 'typeorm';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type {
  CopilotPendingAction,
  ICopilotPendingActionRepository,
  SendReminderEmailPayload,
} from '../application/pending-action-repository.port';
import { CopilotPendingActionOrmEntity } from './copilot-pending-action.orm-entity';

const PENDING_ACTION_SELECT = {
  id: true,
  organizationId: true,
  conversationId: true,
  actionType: true,
  payload: true,
  status: true,
  createdAt: true,
  resolvedAt: true,
  resolvedByUserId: true,
} as const;

function toDomain(row: CopilotPendingActionOrmEntity): CopilotPendingAction {
  return {
    id: row.id,
    organizationId: row.organizationId,
    conversationId: row.conversationId,
    actionType: row.actionType,
    payload: row.payload,
    status: row.status,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    resolvedByUserId: row.resolvedByUserId,
  };
}

@Injectable()
export class TypeOrmCopilotPendingActionRepository
  extends BaseRepository<CopilotPendingActionOrmEntity>
  implements ICopilotPendingActionRepository
{
  constructor(
    @InjectRepository(CopilotPendingActionOrmEntity)
    repo: Repository<CopilotPendingActionOrmEntity>,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async create(
    conversationId: string,
    payload: SendReminderEmailPayload,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction> {
    const repo = manager
      ? manager.getRepository(CopilotPendingActionOrmEntity)
      : this.ormRepo;
    const row = await repo.save({
      id: randomUUID(),
      organizationId: this.tenantContext.getOrganizationId(),
      conversationId,
      actionType: 'SEND_REMINDER_EMAIL' as const,
      payload,
      status: 'PENDING' as const,
      createdAt: new Date(),
      resolvedAt: null,
      resolvedByUserId: null,
    });
    return toDomain(row);
  }

  async findById(id: string): Promise<CopilotPendingAction | null> {
    const row = await this.scopedFindOne({ id });
    return row ? toDomain(row) : null;
  }

  async markExpired(id: string): Promise<void> {
    const organizationId = this.tenantContext.getOrganizationId();
    await this.ormRepo
      .createQueryBuilder()
      .update(CopilotPendingActionOrmEntity)
      .set({ status: 'EXPIRED', resolvedAt: new Date() })
      .where('id = :id', { id })
      .andWhere('"organizationId" = :organizationId', { organizationId })
      .andWhere('status IN (:...statuses)', {
        statuses: ['PENDING', 'CONFIRMED', 'CANCELLED'],
      })
      .execute();
  }

  confirmIfPending(
    id: string,
    resolvedByUserId: string,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction | null> {
    return this.resolveIfPending(id, resolvedByUserId, 'CONFIRMED', manager);
  }

  cancelIfPending(
    id: string,
    resolvedByUserId: string,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction | null> {
    return this.resolveIfPending(id, resolvedByUserId, 'CANCELLED', manager);
  }

  private async resolveIfPending(
    id: string,
    resolvedByUserId: string,
    status: 'CONFIRMED' | 'CANCELLED',
    manager?: EntityManager,
  ): Promise<CopilotPendingAction | null> {
    const organizationId = this.tenantContext.getOrganizationId();
    const repo = manager
      ? manager.getRepository(CopilotPendingActionOrmEntity)
      : this.ormRepo;
    const result = await repo
      .createQueryBuilder()
      .update(CopilotPendingActionOrmEntity)
      .set({ status, resolvedAt: new Date(), resolvedByUserId })
      .where('id = :id', { id })
      .andWhere('"organizationId" = :organizationId', { organizationId })
      .andWhere('status = :status', { status: 'PENDING' })
      .returning('*')
      .execute();
    const row = result.raw[0] as CopilotPendingActionOrmEntity | undefined;
    return row ? toDomain(row) : null;
  }

  async findLatestForDraftIds(
    draftIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, CopilotPendingAction>> {
    const map = new Map<string, CopilotPendingAction>();
    if (draftIds.length === 0) return map;

    // Filters on a JSONB path (payload->>'draftId'), which FindOptionsWhere
    // can't express — BaseRepository's scopedFindMany/scopedFindOne don't
    // apply here, so organizationId is added manually below instead.
    const organizationId = this.tenantContext.getOrganizationId();
    const repo = manager
      ? manager.getRepository(CopilotPendingActionOrmEntity)
      : this.ormRepo;
    const rows = await repo
      .createQueryBuilder('action')
      .where('action.organizationId = :organizationId', { organizationId })
      .andWhere(`action.payload ->> 'draftId' IN (:...draftIds)`, {
        draftIds,
      })
      .orderBy('action.createdAt', 'ASC')
      .getMany();

    // Ascending order means each later row for the same draftId overwrites
    // the earlier one, leaving the latest action per draft in the map.
    for (const row of rows) {
      map.set(row.payload.draftId, toDomain(row));
    }
    return map;
  }

  async findCurrentPending(
    conversationId: string,
  ): Promise<CopilotPendingAction | null> {
    const rows = await this.scopedFindMany(
      { conversationId, status: 'PENDING' },
      {
        select: PENDING_ACTION_SELECT,
        order: { createdAt: 'DESC' },
        take: 1,
      },
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async findCurrentPendings(
    conversationId: string,
  ): Promise<CopilotPendingAction[]> {
    const rows = await this.scopedFindMany(
      { conversationId, status: 'PENDING' },
      {
        select: PENDING_ACTION_SELECT,
        order: { createdAt: 'ASC' },
      },
    );
    return rows.map(toDomain);
  }

  async findByIds(ids: string[]): Promise<CopilotPendingAction[]> {
    if (ids.length === 0) return [];
    const rows = await this.scopedFindMany(
      { id: In(ids) },
      { select: PENDING_ACTION_SELECT },
    );
    return rows.map(toDomain);
  }

  async findLatestResolved(
    conversationId: string,
  ): Promise<CopilotPendingAction | null> {
    const rows = await this.scopedFindMany(
      { conversationId, status: Not('PENDING') },
      {
        select: PENDING_ACTION_SELECT,
        order: { resolvedAt: 'DESC', createdAt: 'DESC' },
        take: 1,
      },
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }
}
