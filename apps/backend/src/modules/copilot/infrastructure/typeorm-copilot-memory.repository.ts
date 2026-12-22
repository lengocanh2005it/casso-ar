import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { DataSource, In, IsNull, MoreThan } from 'typeorm';
import { deleteOlderThan } from '../../../common/database/delete-older-than';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type {
  CopilotMemoryOwner,
  CopilotMemoryView,
  ICopilotMemoryRepository,
} from '../application/copilot-memory-repository.port';
import type { CopilotMemory } from '../domain/copilot-memory';
import { CopilotMemoryOrmEntity } from './copilot-memory.orm-entity';

const MEMORY_SELECT = {
  id: true,
  organizationId: true,
  userId: true,
  customerId: true,
  content: true,
  createdAt: true,
  expiresAt: true,
} as const;

@Injectable()
export class TypeOrmCopilotMemoryRepository
  extends BaseRepository<CopilotMemoryOrmEntity>
  implements ICopilotMemoryRepository
{
  constructor(
    @InjectRepository(CopilotMemoryOrmEntity)
    repo: Repository<CopilotMemoryOrmEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async lockOwner(
    owner: CopilotMemoryOwner,
    manager: EntityManager,
  ): Promise<void> {
    this.assertTenant(owner);
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `copilot-memory:${owner.organizationId}:${owner.userId}`,
    ]);
  }

  async listActive(
    owner: CopilotMemoryOwner,
    salesRepresentativeId: string | null,
    now: Date,
    manager?: EntityManager,
  ): Promise<CopilotMemoryView[]> {
    this.assertTenant(owner);
    const rows: Array<CopilotMemory & { customerName: string | null }> = await (
      manager ?? this.dataSource
    ).query(
      `
        SELECT m.id, m."organizationId", m."userId", m."customerId", m.content,
          m."createdAt", m."expiresAt", c.name AS "customerName"
        FROM copilot_memories m
        LEFT JOIN customers c
          ON c.id = m."customerId"
          AND c."organizationId" = m."organizationId"
          AND ($3::text IS NULL OR EXISTS (
            SELECT 1 FROM receivables r
            WHERE r."organizationId" = c."organizationId"
              AND r."customerId" = c.id::text
              AND r."salesRepresentativeId" = $3::text
          ))
        WHERE m."organizationId" = $1
          AND m."userId" = $2
          AND m."replacedById" IS NULL
          AND m."expiresAt" > $4
        ORDER BY m."createdAt" DESC, m.id
      `,
      [owner.organizationId, owner.userId, salesRepresentativeId, now],
    );
    return rows.map((row) => ({
      ...toDomain(row),
      customerName: row.customerName,
      customerAccessible: row.customerId === null || row.customerName !== null,
    }));
  }

  async insert(
    memory: CopilotMemory,
    manager: EntityManager,
  ): Promise<boolean> {
    this.assertTenant(memory);
    // Điều kiện membership chặn yêu cầu đang chạy dở để lại ghi nhớ của một
    // thành viên vừa bị xoá khỏi tổ chức.
    const rows: Array<{ id: string }> = await manager.query(
      `
        INSERT INTO copilot_memories
          (id, "organizationId", "userId", "customerId", content, "createdAt", "expiresAt")
        SELECT $1::uuid, $2::varchar, $3::varchar, $4::uuid, $5::varchar,
          $6::timestamptz, $7::timestamptz
        WHERE EXISTS (
          SELECT 1 FROM memberships
          WHERE "organizationId" = $2::varchar AND "userId" = $3::varchar
        )
        RETURNING id
      `,
      [
        memory.id,
        memory.organizationId,
        memory.userId,
        memory.customerId,
        memory.content,
        memory.createdAt,
        memory.expiresAt,
      ],
    );
    return rows.length === 1;
  }

  async renew(
    owner: CopilotMemoryOwner,
    id: string,
    expiresAt: Date,
    manager: EntityManager,
  ): Promise<void> {
    await this.rows(owner, manager).update(
      { id, ...scope(owner) },
      { expiresAt },
    );
  }

  async markReplaced(
    owner: CopilotMemoryOwner,
    ids: string[],
    replacedById: string,
    manager: EntityManager,
  ): Promise<void> {
    await this.rows(owner, manager).update(
      { id: In(ids), ...scope(owner) },
      { replacedById },
    );
  }

  async findReplacedBy(
    owner: CopilotMemoryOwner,
    id: string,
    now: Date,
    manager: EntityManager,
  ): Promise<CopilotMemory[]> {
    const rows = await this.rows(owner, manager).find({
      select: MEMORY_SELECT,
      where: { replacedById: id, expiresAt: MoreThan(now), ...scope(owner) },
    });
    return rows.map(toDomain);
  }

  async restore(
    owner: CopilotMemoryOwner,
    ids: string[],
    manager: EntityManager,
  ): Promise<void> {
    await this.rows(owner, manager).update(
      { id: In(ids), ...scope(owner) },
      { replacedById: null },
    );
  }

  async delete(
    owner: CopilotMemoryOwner,
    id: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    if (!manager) {
      return this.dataSource.transaction((tx) => this.delete(owner, id, tx));
    }
    await this.lockOwner(owner, manager);
    const result = await this.rows(owner, manager).delete({
      id,
      replacedById: IsNull(),
      ...scope(owner),
    });
    return (result.affected ?? 0) > 0;
  }

  async deleteAll(
    owner: CopilotMemoryOwner,
    manager?: EntityManager,
  ): Promise<void> {
    if (!manager) {
      return this.dataSource.transaction((tx) => this.deleteAll(owner, tx));
    }
    await this.lockOwner(owner, manager);
    await this.rows(owner, manager).delete(scope(owner));
  }

  // Tác vụ dọn dữ liệu hằng ngày trên mọi tổ chức, không có ngữ cảnh tenant.
  async deleteExpired(now: Date): Promise<number> {
    return deleteOlderThan(this.ormRepo, 'expiresAt', now);
  }

  private rows(
    owner: CopilotMemoryOwner,
    manager: EntityManager,
  ): Repository<CopilotMemoryOrmEntity> {
    this.assertTenant(owner);
    return manager.getRepository(CopilotMemoryOrmEntity);
  }

  private assertTenant({ organizationId }: CopilotMemoryOwner): void {
    if (this.tenantContext.getOrganizationId() !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Tổ chức không khớp với ngữ cảnh hiện tại.',
      );
    }
  }
}

function scope({ organizationId, userId }: CopilotMemoryOwner) {
  return { organizationId, userId };
}

function toDomain(row: CopilotMemory): CopilotMemory {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    customerId: row.customerId,
    content: row.content,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}
