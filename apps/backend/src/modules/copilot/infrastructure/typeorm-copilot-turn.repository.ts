import type { Role } from '@casso-ar/shared-types';
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { DataSource, In } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type {
  BeginTurnInput,
  BeginTurnResult,
  CopilotTurnClaimResult,
  CopilotTurnOwner,
  CopilotTurnReading,
  CopilotTurnRef,
  ICopilotTurnRepository,
} from '../application/copilot-turn-repository.port';
import {
  COPILOT_TURN_CHECKPOINT_TTL_MINUTES,
  COPILOT_TURN_LEASE_SECONDS,
  type CopilotTurn,
  type CopilotTurnCheckpoint,
  CopilotTurnLeaseLostError,
  type CopilotTurnStatus,
  type CopilotTurnToolCall,
  MAX_COPILOT_TURN_AUTO_RESUMES,
} from '../domain/copilot-turn';
import { CopilotTurnOrmEntity } from './copilot-turn.orm-entity';

/** Cột chọn chung, không gồm nội dung checkpoint nặng. */
const TURN_SELECT_NO_CHECKPOINT = {
  id: true,
  organizationId: true,
  userId: true,
  conversationId: true,
  turnKey: true,
  userMessageId: true,
  role: true,
  draftChoice: true,
  status: true,
  attempt: true,
  autoResumeCount: true,
  leaseExpiresAt: true,
  stopRequested: true,
  checkpointExpiresAt: true,
  errorCode: true,
  assistantMessageId: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class TypeOrmCopilotTurnRepository
  extends BaseRepository<CopilotTurnOrmEntity>
  implements ICopilotTurnRepository
{
  constructor(
    @InjectRepository(CopilotTurnOrmEntity)
    repo: Repository<CopilotTurnOrmEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async begin(
    input: BeginTurnInput,
    manager: EntityManager,
  ): Promise<BeginTurnResult> {
    this.assertTenant(input);
    // Serialize begin calls for the same conversation.
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
      `copilot-turn:${input.organizationId}:${input.conversationId}`,
    ]);

    const turnRepo = manager.getRepository(CopilotTurnOrmEntity);

    // One scoped query: same key OR any unfinished turn in the conversation.
    const scope = {
      organizationId: input.organizationId,
      conversationId: input.conversationId,
    };
    const existing = await turnRepo.find({
      where: [
        { ...scope, turnKey: input.turnKey },
        { ...scope, status: In(['RUNNING', 'INTERRUPTED']) },
      ],
      lock: { mode: 'pessimistic_write' },
    });

    // Same key already exists?
    const sameKey = existing.find((t) => t.turnKey === input.turnKey);
    if (sameKey) {
      if (sameKey.userId !== input.userId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Idempotency key này đã được dùng bởi người dùng khác.',
        );
      }
      return { turn: toDomain(sameKey), existing: true };
    }

    // Another unfinished turn in this conversation?
    const unfinished = existing.find(
      (t) => t.status === 'RUNNING' || t.status === 'INTERRUPTED',
    );
    if (unfinished) {
      if (await isLeaseAlive(manager, unfinished.id, input.organizationId)) {
        throw new AppError(
          ErrorCode.CONFLICT,
          'Copilot vẫn đang trả lời câu hỏi trước. Vui lòng đợi một chút.',
          { reason: 'TURN_RUNNING' },
        );
      }
      // Lease lapsed → cancel the old turn and clear its checkpoint.
      unfinished.status = 'CANCELLED';
      unfinished.checkpoint = null;
      unfinished.checkpointExpiresAt = null;
      unfinished.leaseExpiresAt = null;
      await turnRepo.save(unfinished);
    }

    // Insert the new RUNNING turn. All timestamps and TTL from the database clock.
    const dbTimes = await manager.query<
      Array<{ lease: Date; ttl: Date; created: Date; updated: Date }>
    >(
      `SELECT now() + make_interval(secs => $1) AS lease,
              now() + make_interval(mins => $2) AS ttl,
              now() AS created, now() AS updated`,
      [COPILOT_TURN_LEASE_SECONDS, COPILOT_TURN_CHECKPOINT_TTL_MINUTES],
    );
    const t = dbTimes[0];

    const entity = turnRepo.create({
      organizationId: input.organizationId,
      userId: input.userId,
      conversationId: input.conversationId,
      turnKey: input.turnKey,
      userMessageId: input.userMessageId,
      role: input.role,
      draftChoice: input.draftChoice,
      status: 'RUNNING',
      attempt: 1,
      autoResumeCount: 0,
      leaseExpiresAt: t.lease,
      stopRequested: false,
      checkpoint: null,
      checkpointExpiresAt: t.ttl,
      errorCode: null,
      assistantMessageId: null,
      createdAt: t.created,
      updatedAt: t.updated,
    });
    const saved = await turnRepo.save(entity);
    return { turn: toDomain(saved), existing: false };
  }

  async claim(
    owner: CopilotTurnOwner,
    turnKey: string,
    options: { manual: boolean; role: Role },
  ): Promise<CopilotTurnClaimResult> {
    this.assertTenant(owner);
    return this.dataSource.transaction(async (manager) => {
      const turnRepo = manager.getRepository(CopilotTurnOrmEntity);
      const turn = await turnRepo.findOne({
        where: {
          organizationId: owner.organizationId,
          userId: owner.userId,
          conversationId: owner.conversationId,
          turnKey,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!turn) return { kind: 'NOT_FOUND' };

      if (isFinished(turn.status)) {
        return { kind: 'FINISHED', status: turn.status };
      }

      if (await isLeaseAlive(manager, turn.id, owner.organizationId)) {
        return { kind: 'RUNNING' };
      }

      // An explicit Stop must win over a crash: if stopRequested is set,
      // finalize as STOPPED instead of claiming.
      if (turn.stopRequested) {
        turn.status = 'STOPPED';
        turn.checkpoint = null;
        turn.checkpointExpiresAt = null;
        turn.leaseExpiresAt = null;
        await turnRepo.save(turn);
        return { kind: 'FINISHED', status: 'STOPPED' };
      }

      if (turn.role !== options.role) {
        turn.status = 'CANCELLED';
        turn.checkpoint = null;
        turn.checkpointExpiresAt = null;
        turn.leaseExpiresAt = null;
        await turnRepo.save(turn);
        return { kind: 'ROLE_CHANGED' };
      }

      if (await isTtlOver(manager, turn.id, owner.organizationId)) {
        turn.checkpoint = null;
        turn.checkpointExpiresAt = null;
        await turnRepo.save(turn);
        return { kind: 'EXPIRED' };
      }

      if (
        !options.manual &&
        (turn.status === 'INTERRUPTED' ||
          turn.autoResumeCount >= MAX_COPILOT_TURN_AUTO_RESUMES)
      ) {
        return { kind: 'NEEDS_USER' };
      }

      // Claim it: single UPDATE, fresh lease, attempt+1, checkpoint untouched.
      // All timestamps computed by the database clock inside the UPDATE.
      // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
      const [result] = await manager.query<[Array<{ id: string }>, number]>(
        `UPDATE copilot_turns
         SET attempt = attempt + 1,
             status = 'RUNNING',
             "leaseExpiresAt" = now() + make_interval(secs => $3),
             "stopRequested" = false,
             "errorCode" = NULL,
             "autoResumeCount" = "autoResumeCount" + $4,
             "updatedAt" = now()
         WHERE id = $1 AND "organizationId" = $2
         RETURNING id`,
        [
          turn.id,
          owner.organizationId,
          COPILOT_TURN_LEASE_SECONDS,
          options.manual ? 0 : 1,
        ],
      );
      if (result.length === 0) return { kind: 'NOT_FOUND' };
      const updated = await turnRepo.findOne({
        where: { id: turn.id, organizationId: owner.organizationId },
      });
      if (!updated) return { kind: 'NOT_FOUND' };
      return { kind: 'CLAIMED', turn: toDomain(updated) };
    });
  }

  async restart(
    owner: CopilotTurnOwner,
    turnKey: string,
    options: { role: Role },
  ): Promise<CopilotTurnClaimResult> {
    this.assertTenant(owner);
    return this.dataSource.transaction(async (manager) => {
      const turnRepo = manager.getRepository(CopilotTurnOrmEntity);
      const turn = await turnRepo.findOne({
        where: {
          organizationId: owner.organizationId,
          userId: owner.userId,
          conversationId: owner.conversationId,
          turnKey,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!turn) return { kind: 'NOT_FOUND' };

      if (isFinished(turn.status)) {
        return { kind: 'FINISHED', status: turn.status };
      }

      if (await isLeaseAlive(manager, turn.id, owner.organizationId)) {
        return { kind: 'RUNNING' };
      }

      // An explicit Stop must win over a crash: if stopRequested is set,
      // finalize as STOPPED instead of restarting.
      if (turn.stopRequested) {
        turn.status = 'STOPPED';
        turn.checkpoint = null;
        turn.checkpointExpiresAt = null;
        turn.leaseExpiresAt = null;
        await turnRepo.save(turn);
        return { kind: 'FINISHED', status: 'STOPPED' };
      }

      if (turn.role !== options.role) {
        turn.status = 'CANCELLED';
        turn.checkpoint = null;
        turn.checkpointExpiresAt = null;
        turn.leaseExpiresAt = null;
        await turnRepo.save(turn);
        return { kind: 'ROLE_CHANGED' };
      }

      const ttlOver = await isTtlOver(manager, turn.id, owner.organizationId);
      if (!ttlOver) {
        // Not expired: still resumable via claim, not restart.
        return { kind: 'NOT_EXPIRED' };
      }

      // Restart: fresh attempt, empty checkpoint, reset autoResumeCount, new TTL.
      // All timestamps computed by the database clock inside the UPDATE.
      // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
      const [result] = await manager.query<[Array<{ id: string }>, number]>(
        `UPDATE copilot_turns
         SET attempt = attempt + 1,
             status = 'RUNNING',
             checkpoint = NULL,
             "checkpointExpiresAt" = now() + make_interval(mins => $3),
             "leaseExpiresAt" = now() + make_interval(secs => $4),
             "stopRequested" = false,
             "errorCode" = NULL,
             "autoResumeCount" = 0,
             "updatedAt" = now()
         WHERE id = $1 AND "organizationId" = $2
         RETURNING id`,
        [
          turn.id,
          owner.organizationId,
          COPILOT_TURN_CHECKPOINT_TTL_MINUTES,
          COPILOT_TURN_LEASE_SECONDS,
        ],
      );
      if (result.length === 0) return { kind: 'NOT_FOUND' };
      const updated = await turnRepo.findOne({
        where: { id: turn.id, organizationId: owner.organizationId },
      });
      if (!updated) return { kind: 'NOT_FOUND' };
      return { kind: 'CLAIMED', turn: toDomain(updated) };
    });
  }

  async renew(ref: CopilotTurnRef): Promise<{
    owned: boolean;
    stopRequested: boolean;
  }> {
    this.assertTenant(ref);
    // Single UPDATE: only sets lease and updatedAt. Requires RUNNING status.
    // All timestamps computed by the database clock inside the UPDATE.
    // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
    const [rows] = await this.dataSource.query<
      [Array<{ stopRequested: boolean }>, number]
    >(
      `UPDATE copilot_turns
       SET "leaseExpiresAt" = now() + make_interval(secs => $4),
           "updatedAt" = now()
       WHERE id = $1 AND "organizationId" = $2 AND attempt = $3
         AND status = 'RUNNING'
       RETURNING "stopRequested"`,
      [ref.id, ref.organizationId, ref.attempt, COPILOT_TURN_LEASE_SECONDS],
    );
    if (rows.length === 0) return { owned: false, stopRequested: false };
    return { owned: true, stopRequested: rows[0].stopRequested };
  }

  async saveRound(
    ref: CopilotTurnRef,
    index: number,
    data: { content: string; toolCalls: CopilotTurnToolCall[] },
    manager?: EntityManager,
  ): Promise<void> {
    await this.mutateCheckpoint(ref, manager, (checkpoint) => {
      const rounds = checkpoint.rounds ?? [];
      if (index !== rounds.length) {
        throw new Error(
          `saveRound: index ${index} phải bằng số round hiện có (${rounds.length})`,
        );
      }
      rounds.push({
        content: data.content,
        toolCalls: data.toolCalls,
        results: {},
        batchItems: {},
      });
      return { rounds };
    });
  }

  async saveToolResult(
    ref: CopilotTurnRef,
    index: number,
    callId: string,
    result: unknown,
    manager?: EntityManager,
  ): Promise<void> {
    await this.mutateCheckpoint(ref, manager, (checkpoint) => {
      const rounds = checkpoint.rounds ?? [];
      if (index >= rounds.length) {
        throw new Error(
          `saveToolResult: round ${index} không tồn tại (chỉ có ${rounds.length} round)`,
        );
      }
      const round = rounds[index];
      rounds[index] = {
        ...round,
        results: { ...round.results, [callId]: result },
      };
      return { rounds };
    });
  }

  async saveBatchItem(
    ref: CopilotTurnRef,
    index: number,
    callId: string,
    receivableId: string,
    item: unknown,
    manager?: EntityManager,
  ): Promise<void> {
    await this.mutateCheckpoint(ref, manager, (checkpoint) => {
      const rounds = checkpoint.rounds ?? [];
      if (index >= rounds.length) {
        throw new Error(
          `saveBatchItem: round ${index} không tồn tại (chỉ có ${rounds.length} round)`,
        );
      }
      const round = rounds[index];
      rounds[index] = {
        ...round,
        batchItems: {
          ...round.batchItems,
          [callId]: {
            ...(round.batchItems[callId] ?? {}),
            [receivableId]: item,
          },
        },
      };
      return { rounds };
    });
  }

  async finish(
    ref: CopilotTurnRef,
    input: {
      status: 'COMPLETED' | 'STOPPED';
      assistantMessageId: string | null;
    },
    manager?: EntityManager,
  ): Promise<void> {
    this.assertTenant(ref);
    const run = async (db: EntityManager | DataSource) => {
      // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
      const [result] = await db.query<[Array<{ id: string }>, number]>(
        `UPDATE copilot_turns
         SET status = $4,
             "assistantMessageId" = $5,
             checkpoint = NULL,
             "checkpointExpiresAt" = NULL,
             "leaseExpiresAt" = NULL,
             "updatedAt" = now()
         WHERE id = $1 AND "organizationId" = $2 AND attempt = $3
           AND status = 'RUNNING'
         RETURNING id`,
        [
          ref.id,
          ref.organizationId,
          ref.attempt,
          input.status,
          input.assistantMessageId,
        ],
      );
      if (result.length === 0) throw new CopilotTurnLeaseLostError();
    };

    if (manager) {
      await run(manager);
    } else {
      await this.dataSource.transaction((tx) => run(tx));
    }
  }

  async interrupt(ref: CopilotTurnRef, errorCode: string): Promise<void> {
    this.assertTenant(ref);
    // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
    const [result] = await this.dataSource.query<
      [Array<{ id: string }>, number]
    >(
      `UPDATE copilot_turns
       SET status = 'INTERRUPTED',
           "errorCode" = $4,
           "leaseExpiresAt" = NULL,
           "updatedAt" = now()
       WHERE id = $1 AND "organizationId" = $2 AND attempt = $3
         AND status = 'RUNNING'
       RETURNING id`,
      [ref.id, ref.organizationId, ref.attempt, errorCode],
    );
    if (result.length === 0) throw new CopilotTurnLeaseLostError();
  }

  async requestStop(
    owner: CopilotTurnOwner,
    turnKey: string,
  ): Promise<boolean> {
    this.assertTenant(owner);
    return this.dataSource.transaction(async (manager) => {
      const turnRepo = manager.getRepository(CopilotTurnOrmEntity);
      const turn = await turnRepo.findOne({
        where: {
          organizationId: owner.organizationId,
          userId: owner.userId,
          conversationId: owner.conversationId,
          turnKey,
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!turn) return false;

      if (isFinished(turn.status)) return false;

      if (await isLeaseAlive(manager, turn.id, owner.organizationId)) {
        await manager.query(
          `UPDATE copilot_turns SET "stopRequested" = true, "updatedAt" = now()
           WHERE id = $1 AND "organizationId" = $2`,
          [turn.id, owner.organizationId],
        );
        return true;
      }

      // Unfinished but nobody runs it → STOPPED, clear checkpoint.
      await manager.query(
        `UPDATE copilot_turns
         SET status = 'STOPPED', checkpoint = NULL, "checkpointExpiresAt" = NULL,
             "leaseExpiresAt" = NULL, "updatedAt" = now()
         WHERE id = $1 AND "organizationId" = $2`,
        [turn.id, owner.organizationId],
      );
      return true;
    });
  }

  async findByKey(
    owner: CopilotTurnOwner,
    turnKey: string,
  ): Promise<CopilotTurnReading | null> {
    this.assertTenant(owner);
    const turn = await this.ormRepo.findOne({
      where: {
        organizationId: owner.organizationId,
        userId: owner.userId,
        conversationId: owner.conversationId,
        turnKey,
      },
      select: TURN_SELECT_NO_CHECKPOINT,
    });
    return this.withDatabaseNow(turn);
  }

  async findLatest(
    owner: CopilotTurnOwner,
  ): Promise<CopilotTurnReading | null> {
    this.assertTenant(owner);
    const turn = await this.ormRepo.findOne({
      where: {
        organizationId: owner.organizationId,
        userId: owner.userId,
        conversationId: owner.conversationId,
      },
      order: { createdAt: 'DESC' },
      select: TURN_SELECT_NO_CHECKPOINT,
    });
    return this.withDatabaseNow(turn);
  }

  private async withDatabaseNow(
    turn: CopilotTurnOrmEntity | null,
  ): Promise<CopilotTurnReading | null> {
    if (!turn) return null;
    const [{ now }] = await this.dataSource.query<[{ now: Date }]>(
      'SELECT now() AS now',
    );
    return { turn: toDomainWithoutCheckpoint(turn), now };
  }

  // Tác vụ dọn dữ liệu hằng ngày trên mọi tổ chức, không có ngữ cảnh tenant.
  async clearExpiredCheckpoints(): Promise<number> {
    // TypeORM query() returns [rows, count] for UPDATE ... RETURNING.
    const [, count] = await this.dataSource.query<
      [Array<{ id: string }>, number]
    >(
      `UPDATE copilot_turns
       SET checkpoint = NULL, "checkpointExpiresAt" = NULL, "updatedAt" = now()
       WHERE status IN ('RUNNING', 'INTERRUPTED')
         AND "checkpointExpiresAt" IS NOT NULL
         AND "checkpointExpiresAt" <= now()
         AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= now())
       RETURNING id`,
    );
    return count;
  }

  async deleteOldFinished(before: Date): Promise<number> {
    // Delete finished turns AND expired unfinished turns (lease not alive).
    // TypeORM query() returns [rows, count] for DELETE ... RETURNING.
    const [, count] = await this.dataSource.query<
      [Array<{ id: string }>, number]
    >(
      `DELETE FROM copilot_turns
       WHERE "updatedAt" < $1
         AND (
           status IN ('COMPLETED', 'STOPPED', 'CANCELLED')
           OR (
             status IN ('RUNNING', 'INTERRUPTED')
             AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= now())
           )
         )
       RETURNING id`,
      [before],
    );
    return count;
  }

  /**
   * Read-modify-write the checkpoint inside a row lock. Atomic across
   * concurrent callers because SELECT ... FOR UPDATE serializes them.
   * Requires status=RUNNING and matching attempt; renews the checkpoint TTL.
   * Zero rows → CopilotTurnLeaseLostError.
   */
  private async mutateCheckpoint(
    ref: CopilotTurnRef,
    manager: EntityManager | undefined,
    mutate: (checkpoint: CopilotTurnCheckpoint) => CopilotTurnCheckpoint,
  ): Promise<void> {
    this.assertTenant(ref);
    const run = async (db: EntityManager | DataSource) => {
      const turnRepo = db.getRepository(CopilotTurnOrmEntity);
      const turn = await turnRepo.findOne({
        where: {
          id: ref.id,
          organizationId: ref.organizationId,
          attempt: ref.attempt,
          status: 'RUNNING',
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (!turn) throw new CopilotTurnLeaseLostError();

      const checkpoint = turn.checkpoint ?? { rounds: [] };
      turn.checkpoint = mutate(checkpoint);

      // Use a single UPDATE with database-computed timestamps.
      await db.query(
        `UPDATE copilot_turns
         SET checkpoint = $3::jsonb,
             "checkpointExpiresAt" = now() + make_interval(mins => $4),
             "updatedAt" = now()
         WHERE id = $1 AND "organizationId" = $2`,
        [
          ref.id,
          ref.organizationId,
          JSON.stringify(turn.checkpoint),
          COPILOT_TURN_CHECKPOINT_TTL_MINUTES,
        ],
      );
    };

    if (manager) {
      await run(manager);
    } else {
      await this.dataSource.transaction((tx) => run(tx));
    }
  }

  private assertTenant({ organizationId }: { organizationId: string }): void {
    if (this.tenantContext.getOrganizationId() !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Tổ chức không khớp với ngữ cảnh hiện tại.',
      );
    }
  }
}

/** Check lease against the database clock, never new Date(). */
async function isLeaseAlive(
  db: EntityManager | DataSource,
  turnId: string,
  organizationId: string,
): Promise<boolean> {
  const rows = await db.query<Array<{ alive: boolean }>>(
    `SELECT ("leaseExpiresAt" IS NOT NULL AND "leaseExpiresAt" > now()) AS alive
     FROM copilot_turns WHERE id = $1 AND "organizationId" = $2`,
    [turnId, organizationId],
  );
  return rows[0]?.alive ?? false;
}

/** Check checkpoint TTL against the database clock. NULL TTL means TTL is over. */
async function isTtlOver(
  db: EntityManager | DataSource,
  turnId: string,
  organizationId: string,
): Promise<boolean> {
  const rows = await db.query<Array<{ over: boolean }>>(
    `SELECT ("checkpointExpiresAt" IS NULL OR "checkpointExpiresAt" <= now()) AS over
     FROM copilot_turns WHERE id = $1 AND "organizationId" = $2`,
    [turnId, organizationId],
  );
  return rows[0]?.over ?? false;
}

function isFinished(
  status: CopilotTurnStatus,
): status is 'COMPLETED' | 'STOPPED' | 'CANCELLED' {
  return (
    status === 'COMPLETED' || status === 'STOPPED' || status === 'CANCELLED'
  );
}

function toDomain(row: CopilotTurnOrmEntity): CopilotTurn {
  return {
    ...toDomainWithoutCheckpoint(row),
    checkpoint: row.checkpoint ?? null,
  };
}

/** Mapper for rows selected without the checkpoint column. */
function toDomainWithoutCheckpoint(
  row: Omit<CopilotTurnOrmEntity, 'checkpoint'>,
): CopilotTurn {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    conversationId: row.conversationId,
    turnKey: row.turnKey,
    userMessageId: row.userMessageId,
    role: row.role,
    draftChoice: row.draftChoice ?? null,
    status: row.status,
    attempt: row.attempt,
    autoResumeCount: row.autoResumeCount,
    leaseExpiresAt: row.leaseExpiresAt ?? null,
    stopRequested: row.stopRequested ?? false,
    checkpoint: null,
    checkpointExpiresAt: row.checkpointExpiresAt ?? null,
    errorCode: row.errorCode ?? null,
    assistantMessageId: row.assistantMessageId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
