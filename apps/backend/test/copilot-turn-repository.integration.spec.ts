import { randomUUID } from 'node:crypto';
import { Role } from '@casso-ar/shared-types';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { DataSource } from 'typeorm';
import { ErrorCode } from '../src/common/errors/error-code';
import { TenantContextService } from '../src/common/tenancy/tenant-context';
import { AddCopilotTurns20261222000001 } from '../src/database/migrations/20261222000001-add-copilot-turns';
import type {
  CopilotTurnOwner,
  CopilotTurnRef,
} from '../src/modules/copilot/application/copilot-turn-repository.port';
import {
  type CopilotTurn,
  CopilotTurnLeaseLostError,
} from '../src/modules/copilot/domain/copilot-turn';
import { CopilotConversationOrmEntity } from '../src/modules/copilot/infrastructure/copilot-conversation.orm-entity';
import { CopilotTurnOrmEntity } from '../src/modules/copilot/infrastructure/copilot-turn.orm-entity';
import { TypeOrmCopilotTurnRepository } from '../src/modules/copilot/infrastructure/typeorm-copilot-turn.repository';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';

jest.setTimeout(120_000);

// Bảng copilot_turns ở đây do chính migration tạo, không phải synchronize.
describe('Copilot turn repository on real Postgres', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let dataSource: DataSource;
  let repo: TypeOrmCopilotTurnRepository;
  const migration = new AddCopilotTurns20261222000001();
  const tenant = new TenantContextService();

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:16').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: postgres.getConnectionUri(),
      entities: [
        CopilotTurnOrmEntity,
        CopilotConversationOrmEntity,
        MembershipOrmEntity,
      ],
      synchronize: true,
    }).initialize();
    // Drop and recreate via migration so the table shape matches exactly.
    await dataSource.query('DROP TABLE IF EXISTS "copilot_turns"');
    await migrate('up');

    repo = new TypeOrmCopilotTurnRepository(
      dataSource.getRepository(CopilotTurnOrmEntity),
      dataSource,
      tenant,
    );
  }, 120_000);

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    await postgres?.stop();
  });

  async function migrate(direction: 'up' | 'down') {
    const runner = dataSource.createQueryRunner();
    try {
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  }

  async function member(
    role = Role.ACCOUNTANT,
    organizationId: string = randomUUID(),
    userId: string = randomUUID(),
  ) {
    const now = new Date();
    await dataSource.getRepository(MembershipOrmEntity).save({
      id: randomUUID(),
      organizationId,
      userId,
      role,
      invitedAt: now,
      joinedAt: now,
      createdAt: now,
    });
    const user = { userId, organizationId, role };
    const as = <T>(callback: () => Promise<T>) => tenant.run(user, callback);
    return {
      ...user,
      owner: (conversationId: string): CopilotTurnOwner => ({
        organizationId,
        userId,
        conversationId,
      }),
      as,
    };
  }

  async function conversation(
    organizationId: string,
    userId: string,
  ): Promise<string> {
    const id = randomUUID();
    await dataSource.getRepository(CopilotConversationOrmEntity).save({
      id,
      organizationId,
      userId,
      createdAt: new Date(),
      summaryVersion: 1,
    });
    return id;
  }

  async function beginTurn(
    user: Awaited<ReturnType<typeof member>>,
    conversationId: string,
    turnKey: string,
    role?: Role,
  ) {
    return user.as(() =>
      dataSource.transaction((manager) =>
        repo.begin(
          {
            organizationId: user.organizationId,
            userId: user.userId,
            conversationId,
            turnKey,
            userMessageId: randomUUID(),
            role: role ?? user.role,
            draftChoice: null,
          },
          manager,
        ),
      ),
    );
  }

  function ref(turn: CopilotTurn): CopilotTurnRef {
    return {
      id: turn.id,
      organizationId: turn.organizationId,
      attempt: turn.attempt,
    };
  }

  /** Move time forward by updating the row's timestamps directly. */
  async function lapseLease(turnId: string) {
    await dataSource.query(
      `UPDATE copilot_turns SET "leaseExpiresAt" = now() - interval '1 second' WHERE id = $1`,
      [turnId],
    );
  }

  async function expireCheckpoint(turnId: string) {
    await dataSource.query(
      `UPDATE copilot_turns SET "checkpointExpiresAt" = now() - interval '1 second' WHERE id = $1`,
      [turnId],
    );
  }

  async function getRow(turnId: string) {
    const rows = await dataSource.query(
      'SELECT * FROM copilot_turns WHERE id = $1',
      [turnId],
    );
    return rows[0];
  }

  it('gives the migrated table exactly the shape the entity declares', async () => {
    const pending = await dataSource.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('1. two concurrent begin with different keys: one turn, one CONFLICT; same key: one row', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);

    // Same key: one row, second call returns existing.
    const [r1, r2] = await Promise.all([
      beginTurn(user, convId, 'key-same'),
      beginTurn(user, convId, 'key-same'),
    ]);
    expect(r1.existing).toBe(false);
    expect(r2.existing).toBe(true);
    expect(r1.turn.id).toBe(r2.turn.id);
    const count = await dataSource.query(
      'SELECT COUNT(*)::int AS c FROM copilot_turns WHERE "conversationId" = $1',
      [convId],
    );
    expect(count[0].c).toBe(1);

    // Different keys: one succeeds, one gets CONFLICT.
    const convId2 = await conversation(user.organizationId, user.userId);
    const results = await Promise.allSettled([
      beginTurn(user, convId2, 'key-a'),
      beginTurn(user, convId2, 'key-b'),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      errorCode: ErrorCode.CONFLICT,
      details: { reason: 'TURN_RUNNING' },
    });
  });

  it('2. begin cancels a crashed and an interrupted turn, and clears the old checkpoint', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);

    // Create a crashed turn (lease lapsed, checkpoint present).
    const crashed = await beginTurn(user, convId, 'key-crashed');
    await user.as(() =>
      repo.saveRound(ref(crashed.turn), 0, { content: 'old', toolCalls: [] }),
    );
    await lapseLease(crashed.turn.id);

    // begin with a new key should cancel the crashed turn.
    const next = await beginTurn(user, convId, 'key-next');
    expect(next.existing).toBe(false);
    const oldRow = await getRow(crashed.turn.id);
    expect(oldRow.status).toBe('CANCELLED');
    expect(oldRow.checkpoint).toBeNull();

    // Create an interrupted turn.
    const convId2 = await conversation(user.organizationId, user.userId);
    const interrupted = await beginTurn(user, convId2, 'key-interrupted');
    await user.as(() =>
      repo.saveRound(ref(interrupted.turn), 0, {
        content: 'old',
        toolCalls: [],
      }),
    );
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'INTERRUPTED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [interrupted.turn.id],
    );

    const next2 = await beginTurn(user, convId2, 'key-next2');
    expect(next2.existing).toBe(false);
    const oldRow2 = await getRow(interrupted.turn.id);
    expect(oldRow2.status).toBe('CANCELLED');
    expect(oldRow2.checkpoint).toBeNull();
  });

  it('3. two concurrent claim on a crashed turn: exactly one CLAIMED, the other RUNNING', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-claim');
    // begin now sets a TTL, so the turn is claimable after lease lapse.
    await lapseLease(created.turn.id);

    const owner = user.owner(convId);
    const results = await Promise.all([
      user.as(() =>
        repo.claim(owner, 'key-claim', { manual: false, role: user.role }),
      ),
      user.as(() =>
        repo.claim(owner, 'key-claim', { manual: false, role: user.role }),
      ),
    ]);
    const kinds = results.map((r) => r.kind).sort();
    expect(kinds).toEqual(['CLAIMED', 'RUNNING']);
  });

  it('4. after a takeover, the old attempt cannot write; its renew says not owned', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-takeover');
    const oldRef = ref(created.turn);
    await lapseLease(created.turn.id);

    const owner = user.owner(convId);
    // Claim by a new attempt.
    const claimed = await user.as(() =>
      repo.claim(owner, 'key-takeover', { manual: false, role: user.role }),
    );
    expect(claimed.kind).toBe('CLAIMED');

    // Old attempt cannot saveRound.
    await expect(
      user.as(() => repo.saveRound(oldRef, 0, { content: 'x', toolCalls: [] })),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);
    await expect(
      user.as(() => repo.saveToolResult(oldRef, 0, 'call-1', { ok: true })),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);
    await expect(
      user.as(() =>
        repo.saveBatchItem(oldRef, 0, 'call-1', 'rec-1', { ok: true }),
      ),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);
    await expect(
      user.as(() =>
        repo.finish(oldRef, {
          status: 'COMPLETED',
          assistantMessageId: randomUUID(),
        }),
      ),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);
    await expect(
      user.as(() => repo.interrupt(oldRef, 'SOME_ERROR')),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);

    // Old attempt's renew says not owned.
    const renewResult = await user.as(() => repo.renew(oldRef));
    expect(renewResult.owned).toBe(false);
  });

  it('5. saveToolResult with a manager: when the lease is lost, another write in the same transaction rolls back', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-tx');
    const goodRef = ref(created.turn);

    // Create a second turn to write to (so the rollback is observable).
    const convId2 = await conversation(user.organizationId, user.userId);
    const other = await beginTurn(user, convId2, 'key-other');

    // Simulate lease loss by changing the attempt in the DB.
    await dataSource.query(
      'UPDATE copilot_turns SET attempt = attempt + 1 WHERE id = $1',
      [created.turn.id],
    );

    // In one transaction: first write to the OTHER turn, then the failing saveToolResult.
    // The whole transaction must roll back, including the first write.
    await expect(
      user.as(() =>
        dataSource.transaction(async (manager) => {
          // First write: update the other turn's stopRequested.
          await manager.query(
            'UPDATE copilot_turns SET "stopRequested" = true WHERE id = $1',
            [other.turn.id],
          );
          // Then the failing saveToolResult (lease lost).
          await repo.saveToolResult(
            goodRef,
            0,
            'call-1',
            { ok: true },
            manager,
          );
        }),
      ),
    ).rejects.toBeInstanceOf(CopilotTurnLeaseLostError);

    // The first write must have rolled back.
    const otherRow = await getRow(other.turn.id);
    expect(otherRow.stopRequested).toBe(false);
  });

  it('6. parallel saveToolResult for two calls keep both results; same for batch items', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-parallel');
    const turnRef = ref(created.turn);

    // Initialize checkpoint with one round.
    await user.as(() =>
      repo.saveRound(turnRef, 0, {
        content: 'hello',
        toolCalls: [
          { id: 'call-a', name: 'tool', arguments: {} },
          { id: 'call-b', name: 'tool', arguments: {} },
        ],
      }),
    );

    // Two parallel saveToolResult for different calls.
    await Promise.all([
      user.as(() => repo.saveToolResult(turnRef, 0, 'call-a', { result: 'A' })),
      user.as(() => repo.saveToolResult(turnRef, 0, 'call-b', { result: 'B' })),
    ]);

    const row = await getRow(created.turn.id);
    expect(row.checkpoint.rounds[0].results['call-a']).toEqual({ result: 'A' });
    expect(row.checkpoint.rounds[0].results['call-b']).toEqual({ result: 'B' });

    // Two parallel saveBatchItem for different receivables.
    await Promise.all([
      user.as(() =>
        repo.saveBatchItem(turnRef, 0, 'call-a', 'rec-1', { item: 1 }),
      ),
      user.as(() =>
        repo.saveBatchItem(turnRef, 0, 'call-a', 'rec-2', { item: 2 }),
      ),
    ]);

    const row2 = await getRow(created.turn.id);
    expect(row2.checkpoint.rounds[0].batchItems['call-a']['rec-1']).toEqual({
      item: 1,
    });
    expect(row2.checkpoint.rounds[0].batchItems['call-a']['rec-2']).toEqual({
      item: 2,
    });
  });

  it('7. each claim result, including auto-resume maximum and manual claim after it', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-results');
    const turnId = created.turn.id;
    const owner = user.owner(convId);

    // NOT_FOUND for unknown key.
    const notFound = await user.as(() =>
      repo.claim(owner, 'unknown-key', { manual: false, role: user.role }),
    );
    expect(notFound.kind).toBe('NOT_FOUND');

    // RUNNING when lease alive.
    const running = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: false, role: user.role }),
    );
    expect(running.kind).toBe('RUNNING');

    // Lapser lease → CLAIMED (first auto-resume).
    await lapseLease(turnId);
    const claimed1 = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: false, role: user.role }),
    );
    expect(claimed1.kind).toBe('CLAIMED');
    if (claimed1.kind === 'CLAIMED') {
      expect(claimed1.turn.autoResumeCount).toBe(1);
      expect(claimed1.turn.attempt).toBe(2);
    }

    // Lapser lease again → CLAIMED (second auto-resume).
    await lapseLease(turnId);
    const claimed2 = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: false, role: user.role }),
    );
    expect(claimed2.kind).toBe('CLAIMED');
    if (claimed2.kind === 'CLAIMED') {
      expect(claimed2.turn.autoResumeCount).toBe(2);
    }

    // Lapser lease again → NEEDS_USER (auto-resume max reached).
    await lapseLease(turnId);
    const needsUser = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: false, role: user.role }),
    );
    expect(needsUser.kind).toBe('NEEDS_USER');

    // Manual claim still works after auto-resume max.
    await lapseLease(turnId);
    const manual = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: true, role: user.role }),
    );
    expect(manual.kind).toBe('CLAIMED');
    if (manual.kind === 'CLAIMED') {
      expect(manual.turn.autoResumeCount).toBe(2); // unchanged
    }

    // ROLE_CHANGED.
    await lapseLease(turnId);
    const roleChanged = await user.as(() =>
      repo.claim(owner, 'key-results', { manual: true, role: Role.VIEWER }),
    );
    expect(roleChanged.kind).toBe('ROLE_CHANGED');
    const row = await getRow(turnId);
    expect(row.status).toBe('CANCELLED');
    expect(row.checkpoint).toBeNull();

    // FINISHED.
    const convId2 = await conversation(user.organizationId, user.userId);
    const done = await beginTurn(user, convId2, 'key-done');
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'COMPLETED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [done.turn.id],
    );
    const owner2 = user.owner(convId2);
    const finished = await user.as(() =>
      repo.claim(owner2, 'key-done', { manual: false, role: user.role }),
    );
    expect(finished.kind).toBe('FINISHED');
    if (finished.kind === 'FINISHED') expect(finished.status).toBe('COMPLETED');

    // EXPIRED: TTL over.
    const convId3 = await conversation(user.organizationId, user.userId);
    const expired = await beginTurn(user, convId3, 'key-expired');
    await user.as(() =>
      repo.saveRound(ref(expired.turn), 0, { content: 'old', toolCalls: [] }),
    );
    await lapseLease(expired.turn.id);
    await expireCheckpoint(expired.turn.id);
    const owner3 = user.owner(convId3);
    const expiredResult = await user.as(() =>
      repo.claim(owner3, 'key-expired', { manual: false, role: user.role }),
    );
    expect(expiredResult.kind).toBe('EXPIRED');
    const expiredRow = await getRow(expired.turn.id);
    expect(expiredRow.checkpoint).toBeNull();
  });

  it('8. restart works only for EXPIRED and empties the checkpoint', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-restart');
    const turnId = created.turn.id;
    const owner = user.owner(convId);

    // Save a checkpoint via the repository (renews TTL).
    await user.as(() =>
      repo.saveRound(ref(created.turn), 0, { content: 'old', toolCalls: [] }),
    );

    // Not expired yet (lease alive) → RUNNING.
    const restartRunning = await user.as(() =>
      repo.restart(owner, 'key-restart', { role: user.role }),
    );
    expect(restartRunning.kind).toBe('RUNNING');

    // Lapser lease but TTL not over → NOT_EXPIRED (still resumable via claim).
    await lapseLease(turnId);
    const restartCrashed = await user.as(() =>
      repo.restart(owner, 'key-restart', { role: user.role }),
    );
    expect(restartCrashed.kind).toBe('NOT_EXPIRED');

    // Now expire the checkpoint → EXPIRED.
    await expireCheckpoint(turnId);
    const restartExpired = await user.as(() =>
      repo.restart(owner, 'key-restart', { role: user.role }),
    );
    expect(restartExpired.kind).toBe('CLAIMED');
    if (restartExpired.kind === 'CLAIMED') {
      expect(restartExpired.turn.checkpoint).toBeNull();
      expect(restartExpired.turn.autoResumeCount).toBe(0);
      expect(restartExpired.turn.status).toBe('RUNNING');
      expect(restartExpired.turn.attempt).toBe(2);
    }
  });

  it('9. requestStop on a running, a crashed and a finished turn', async () => {
    const user = await member();

    // Running turn: sets stopRequested.
    const convId1 = await conversation(user.organizationId, user.userId);
    const running = await beginTurn(user, convId1, 'key-stop-running');
    const owner1 = user.owner(convId1);
    const stopped1 = await user.as(() =>
      repo.requestStop(owner1, 'key-stop-running'),
    );
    expect(stopped1).toBe(true);
    const row1 = await getRow(running.turn.id);
    expect(row1.stopRequested).toBe(true);
    expect(row1.status).toBe('RUNNING');

    // Crashed turn (lease lapsed): becomes STOPPED, checkpoint cleared.
    const convId2 = await conversation(user.organizationId, user.userId);
    const crashed = await beginTurn(user, convId2, 'key-stop-crashed');
    await user.as(() =>
      repo.saveRound(ref(crashed.turn), 0, { content: 'old', toolCalls: [] }),
    );
    await lapseLease(crashed.turn.id);
    const owner2 = user.owner(convId2);
    const stopped2 = await user.as(() =>
      repo.requestStop(owner2, 'key-stop-crashed'),
    );
    expect(stopped2).toBe(true);
    const row2 = await getRow(crashed.turn.id);
    expect(row2.status).toBe('STOPPED');
    expect(row2.checkpoint).toBeNull();

    // Finished turn: no change.
    const convId3 = await conversation(user.organizationId, user.userId);
    const finished = await beginTurn(user, convId3, 'key-stop-finished');
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'COMPLETED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [finished.turn.id],
    );
    const owner3 = user.owner(convId3);
    const stopped3 = await user.as(() =>
      repo.requestStop(owner3, 'key-stop-finished'),
    );
    expect(stopped3).toBe(false);
  });

  it('10. another user and another organization: NOT_FOUND everywhere, nothing changed', async () => {
    const userA = await member();
    const userB = await member(Role.ACCOUNTANT, userA.organizationId); // same org, different user
    const userC = await member(Role.ACCOUNTANT, randomUUID(), userA.userId); // same user, different org
    const convId = await conversation(userA.organizationId, userA.userId);
    const created = await beginTurn(userA, convId, 'key-isolation');

    // Capture the full row before.
    const before = await getRow(created.turn.id);

    for (const other of [userB, userC]) {
      const otherOwner = other.owner(convId);
      const claimResult = await other.as(() =>
        repo.claim(otherOwner, 'key-isolation', {
          manual: false,
          role: other.role,
        }),
      );
      expect(claimResult.kind).toBe('NOT_FOUND');

      const restartResult = await other.as(() =>
        repo.restart(otherOwner, 'key-isolation', { role: other.role }),
      );
      expect(restartResult.kind).toBe('NOT_FOUND');

      const stopResult = await other.as(() =>
        repo.requestStop(otherOwner, 'key-isolation'),
      );
      expect(stopResult).toBe(false);

      const findResult = await other.as(() =>
        repo.findByKey(otherOwner, 'key-isolation'),
      );
      expect(findResult).toBeNull();

      const findLatestResult = await other.as(() =>
        repo.findLatest(otherOwner),
      );
      expect(findLatestResult).toBeNull();
    }

    // Original turn unchanged — compare the whole row.
    const after = await getRow(created.turn.id);
    expect(after).toEqual(before);
  });

  it('11. finish clears the checkpoint; retention clears expired content but leaves a turn with a live lease alone', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-finish');
    const turnRef = ref(created.turn);

    // Save a checkpoint.
    await user.as(() =>
      repo.saveRound(turnRef, 0, { content: 'hello', toolCalls: [] }),
    );
    let row = await getRow(created.turn.id);
    expect(row.checkpoint).not.toBeNull();

    // Finish clears checkpoint and lease.
    await user.as(() =>
      repo.finish(turnRef, {
        status: 'COMPLETED',
        assistantMessageId: randomUUID(),
      }),
    );
    row = await getRow(created.turn.id);
    expect(row.status).toBe('COMPLETED');
    expect(row.checkpoint).toBeNull();
    expect(row.leaseExpiresAt).toBeNull();

    // Retention: create a crashed turn with expired checkpoint.
    const convId2 = await conversation(user.organizationId, user.userId);
    const crashed = await beginTurn(user, convId2, 'key-retention');
    await user.as(() =>
      repo.saveRound(ref(crashed.turn), 0, { content: 'old', toolCalls: [] }),
    );
    await lapseLease(crashed.turn.id);
    await expireCheckpoint(crashed.turn.id);

    // Create a turn with live lease and expired checkpoint (should NOT be cleared).
    const convId3 = await conversation(user.organizationId, user.userId);
    const liveLease = await beginTurn(user, convId3, 'key-live-lease');
    await user.as(() =>
      repo.saveRound(ref(liveLease.turn), 0, {
        content: 'keep',
        toolCalls: [],
      }),
    );
    await expireCheckpoint(liveLease.turn.id);
    // Ensure lease is alive.
    await dataSource.query(
      `UPDATE copilot_turns SET "leaseExpiresAt" = now() + interval '30 seconds' WHERE id = $1`,
      [liveLease.turn.id],
    );

    const cleared = await repo.clearExpiredCheckpoints();
    expect(cleared).toBe(1); // exactly 1, not >= 1

    const crashedRow = await getRow(crashed.turn.id);
    expect(crashedRow.checkpoint).toBeNull();

    const liveRow = await getRow(liveLease.turn.id);
    expect(liveRow.checkpoint).not.toBeNull(); // live lease → not cleared
  });

  it('12. deleting the conversation deletes its turns', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    await beginTurn(user, convId, 'key-cascade');

    const countBefore = await dataSource.query(
      'SELECT COUNT(*)::int AS c FROM copilot_turns WHERE "conversationId" = $1',
      [convId],
    );
    expect(countBefore[0].c).toBe(1);

    await dataSource.getRepository(CopilotConversationOrmEntity).delete(convId);

    const countAfter = await dataSource.query(
      'SELECT COUNT(*)::int AS c FROM copilot_turns WHERE "conversationId" = $1',
      [convId],
    );
    expect(countAfter[0].c).toBe(0);
  });

  it('13. begin throws FORBIDDEN when the same key belongs to another user', async () => {
    const userA = await member();
    const userB = await member(Role.ACCOUNTANT, userA.organizationId); // same org, different user
    const convId = await conversation(userA.organizationId, userA.userId);

    // User A begins a turn.
    await beginTurn(userA, convId, 'key-shared');

    // User B tries to begin with the same key in the same conversation.
    await expect(beginTurn(userB, convId, 'key-shared')).rejects.toMatchObject({
      errorCode: ErrorCode.FORBIDDEN,
    });
  });

  it('14. same key in two conversations of one user: stopping one leaves the other alone', async () => {
    const user = await member();
    const convId1 = await conversation(user.organizationId, user.userId);
    const convId2 = await conversation(user.organizationId, user.userId);

    await beginTurn(user, convId1, 'key-same');
    await beginTurn(user, convId2, 'key-same');

    // Stop the turn in convId1.
    const owner1 = user.owner(convId1);
    const stopped = await user.as(() => repo.requestStop(owner1, 'key-same'));
    expect(stopped).toBe(true);

    // The turn in convId2 is untouched.
    const owner2 = user.owner(convId2);
    const found = await user.as(() => repo.findByKey(owner2, 'key-same'));
    expect(found).not.toBeNull();
    expect(found?.turn.status).toBe('RUNNING');
    expect(found?.now).toBeInstanceOf(Date);
  });

  it('15. renew on COMPLETED and INTERRUPTED is not owned; renew returns stopRequested after requestStop', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);

    // COMPLETED turn: renew is not owned.
    const completed = await beginTurn(user, convId, 'key-renew-completed');
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'COMPLETED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [completed.turn.id],
    );
    const renewCompleted = await user.as(() => repo.renew(ref(completed.turn)));
    expect(renewCompleted.owned).toBe(false);
    const rowCompleted = await getRow(completed.turn.id);
    expect(rowCompleted.leaseExpiresAt).toBeNull();

    // INTERRUPTED turn: renew is not owned.
    const convId2 = await conversation(user.organizationId, user.userId);
    const interrupted = await beginTurn(user, convId2, 'key-renew-interrupted');
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'INTERRUPTED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [interrupted.turn.id],
    );
    const renewInterrupted = await user.as(() =>
      repo.renew(ref(interrupted.turn)),
    );
    expect(renewInterrupted.owned).toBe(false);

    // renew returns stopRequested: true after requestStop.
    const convId3 = await conversation(user.organizationId, user.userId);
    const running = await beginTurn(user, convId3, 'key-renew-stop');
    const owner3 = user.owner(convId3);
    await user.as(() => repo.requestStop(owner3, 'key-renew-stop'));
    const renewAfterStop = await user.as(() => repo.renew(ref(running.turn)));
    expect(renewAfterStop.owned).toBe(true);
    expect(renewAfterStop.stopRequested).toBe(true);
    const rowAfterStop = await getRow(running.turn.id);
    expect(rowAfterStop.stopRequested).toBe(true);

    // renew still works when lease lapsed but nobody claimed.
    const convId4 = await conversation(user.organizationId, user.userId);
    const lapsed = await beginTurn(user, convId4, 'key-renew-lapsed');
    await lapseLease(lapsed.turn.id);
    const renewLapsed = await user.as(() => repo.renew(ref(lapsed.turn)));
    expect(renewLapsed.owned).toBe(true);
  });

  it('16. claim sets a fresh lease and leaves the checkpoint content intact', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-claim-checkpoint');
    const turnRef = ref(created.turn);

    // Save a checkpoint with specific content.
    const checkpointContent = {
      rounds: [
        {
          content: 'hello world',
          toolCalls: [
            {
              id: 'call-1',
              name: 'getSummary',
              arguments: { customerId: 'c1' },
            },
          ],
          results: { 'call-1': { total: 1000 } },
          batchItems: {},
        },
      ],
    };
    await user.as(() =>
      repo.saveRound(turnRef, 0, {
        content: 'hello world',
        toolCalls: [
          { id: 'call-1', name: 'getSummary', arguments: { customerId: 'c1' } },
        ],
      }),
    );
    await user.as(() =>
      repo.saveToolResult(turnRef, 0, 'call-1', { total: 1000 }),
    );

    // Lapser lease and claim.
    await lapseLease(created.turn.id);
    const owner = user.owner(convId);
    const claimed = await user.as(() =>
      repo.claim(owner, 'key-claim-checkpoint', {
        manual: false,
        role: user.role,
      }),
    );
    expect(claimed.kind).toBe('CLAIMED');
    if (claimed.kind === 'CLAIMED') {
      // Checkpoint content is intact.
      expect(claimed.turn.checkpoint).toEqual(checkpointContent);
      // Lease is fresh (in the future).
      const row = await getRow(created.turn.id);
      const now = new Date();
      expect(new Date(row.leaseExpiresAt).getTime()).toBeGreaterThan(
        now.getTime(),
      );
    }
  });

  it('17. saveToolResult renews the TTL', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-ttl-renew');
    const turnRef = ref(created.turn);

    // Save a round first.
    await user.as(() =>
      repo.saveRound(turnRef, 0, { content: 'hello', toolCalls: [] }),
    );

    // Move time forward a bit by updating the row directly.
    await dataSource.query(
      `UPDATE copilot_turns SET "checkpointExpiresAt" = now() + interval '1 minute' WHERE id = $1`,
      [created.turn.id],
    );
    const middle = await getRow(created.turn.id);
    const ttlMiddle = new Date(middle.checkpointExpiresAt).getTime();

    // saveToolResult should renew the TTL to now + 10 minutes.
    await user.as(() =>
      repo.saveToolResult(turnRef, 0, 'call-1', { ok: true }),
    );
    const after = await getRow(created.turn.id);
    const ttlAfter = new Date(after.checkpointExpiresAt).getTime();

    // TTL should be renewed (greater than the middle value).
    expect(ttlAfter).toBeGreaterThan(ttlMiddle);
  });

  it('18. saveRound must append; saveToolResult on missing round throws', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-append');
    const turnRef = ref(created.turn);

    // saveRound with index 0 (first round) should succeed.
    await user.as(() =>
      repo.saveRound(turnRef, 0, { content: 'round 0', toolCalls: [] }),
    );

    // saveRound with index 1 (second round) should succeed.
    await user.as(() =>
      repo.saveRound(turnRef, 1, { content: 'round 1', toolCalls: [] }),
    );

    // saveRound with index 5 (gap) should throw.
    await expect(
      user.as(() =>
        repo.saveRound(turnRef, 5, { content: 'round 5', toolCalls: [] }),
      ),
    ).rejects.toThrow('phải bằng số round hiện có');

    // saveToolResult on missing round (index 5) should throw.
    await expect(
      user.as(() => repo.saveToolResult(turnRef, 5, 'call-1', { ok: true })),
    ).rejects.toThrow('không tồn tại');

    // saveBatchItem on missing round (index 5) should throw.
    await expect(
      user.as(() =>
        repo.saveBatchItem(turnRef, 5, 'call-1', 'rec-1', { ok: true }),
      ),
    ).rejects.toThrow('không tồn tại');
  });

  it('19. stopRequested wins: automatic claim, manual claim and restart all return FINISHED/STOPPED', async () => {
    const user = await member();

    // Automatic claim after stopRequested.
    const convId1 = await conversation(user.organizationId, user.userId);
    const auto = await beginTurn(user, convId1, 'key-stop-auto');
    const owner1 = user.owner(convId1);
    await user.as(() => repo.requestStop(owner1, 'key-stop-auto'));
    await lapseLease(auto.turn.id);
    const autoResult = await user.as(() =>
      repo.claim(owner1, 'key-stop-auto', { manual: false, role: user.role }),
    );
    expect(autoResult.kind).toBe('FINISHED');
    if (autoResult.kind === 'FINISHED')
      expect(autoResult.status).toBe('STOPPED');
    const autoRow = await getRow(auto.turn.id);
    expect(autoRow.status).toBe('STOPPED');
    expect(autoRow.checkpoint).toBeNull();
    expect(autoRow.leaseExpiresAt).toBeNull();

    // Manual claim after stopRequested.
    const convId2 = await conversation(user.organizationId, user.userId);
    const manual = await beginTurn(user, convId2, 'key-stop-manual');
    const owner2 = user.owner(convId2);
    await user.as(() => repo.requestStop(owner2, 'key-stop-manual'));
    await lapseLease(manual.turn.id);
    const manualResult = await user.as(() =>
      repo.claim(owner2, 'key-stop-manual', { manual: true, role: user.role }),
    );
    expect(manualResult.kind).toBe('FINISHED');
    if (manualResult.kind === 'FINISHED')
      expect(manualResult.status).toBe('STOPPED');

    // Restart after stopRequested.
    const convId3 = await conversation(user.organizationId, user.userId);
    const restart = await beginTurn(user, convId3, 'key-stop-restart');
    const owner3 = user.owner(convId3);
    await user.as(() => repo.requestStop(owner3, 'key-stop-restart'));
    await lapseLease(restart.turn.id);
    const restartResult = await user.as(() =>
      repo.restart(owner3, 'key-stop-restart', { role: user.role }),
    );
    expect(restartResult.kind).toBe('FINISHED');
    if (restartResult.kind === 'FINISHED')
      expect(restartResult.status).toBe('STOPPED');
  });

  it('20. finish with a different tenant context throws TENANT_MISMATCH and row is unchanged', async () => {
    const userA = await member();
    const userB = await member(Role.ACCOUNTANT, randomUUID()); // different org
    const convId = await conversation(userA.organizationId, userA.userId);
    const created = await beginTurn(userA, convId, 'key-tenant-finish');
    const turnRef = ref(created.turn);

    const before = await getRow(created.turn.id);

    // userB tries to finish userA's turn.
    await expect(
      userB.as(() =>
        repo.finish(turnRef, {
          status: 'COMPLETED',
          assistantMessageId: randomUUID(),
        }),
      ),
    ).rejects.toMatchObject({ errorCode: ErrorCode.TENANT_MISMATCH });

    const after = await getRow(created.turn.id);
    expect(after).toEqual(before);
  });

  it('21. renew and saveToolResult in parallel, 40 rounds, lose nothing', async () => {
    const user = await member();
    const convId = await conversation(user.organizationId, user.userId);
    const created = await beginTurn(user, convId, 'key-parallel-40');
    const turnRef = ref(created.turn);

    // Create 40 rounds first.
    for (let i = 0; i < 40; i += 1) {
      await user.as(() =>
        repo.saveRound(turnRef, i, { content: `round ${i}`, toolCalls: [] }),
      );
    }

    // For each round, run renew + saveToolResult + renew in parallel.
    await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        user.as(async () => {
          await Promise.all([
            repo.renew(turnRef),
            repo.saveToolResult(turnRef, i, `call-${i}`, { round: i }),
            repo.renew(turnRef),
          ]);
        }),
      ),
    );

    // All 40 results must be in the checkpoint.
    const row = await getRow(created.turn.id);
    expect(row.checkpoint.rounds).toHaveLength(40);
    for (let i = 0; i < 40; i += 1) {
      expect(row.checkpoint.rounds[i].results[`call-${i}`]).toEqual({
        round: i,
      });
    }
  });

  it('22. deleteOldFinished deletes old finished and expired turns, keeps live ones', async () => {
    const user = await member();

    // Old COMPLETED turn (100 days ago) → should be deleted.
    const convId1 = await conversation(user.organizationId, user.userId);
    const oldCompleted = await beginTurn(user, convId1, 'key-old-completed');
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'COMPLETED', "leaseExpiresAt" = NULL,
       "updatedAt" = now() - interval '100 days' WHERE id = $1`,
      [oldCompleted.turn.id],
    );

    // Old INTERRUPTED turn with lapsed lease (100 days ago) → should be deleted.
    const convId2 = await conversation(user.organizationId, user.userId);
    const oldInterrupted = await beginTurn(
      user,
      convId2,
      'key-old-interrupted',
    );
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'INTERRUPTED', "leaseExpiresAt" = NULL,
       "updatedAt" = now() - interval '100 days' WHERE id = $1`,
      [oldInterrupted.turn.id],
    );

    // Old RUNNING turn with LIVE lease (100 days ago updatedAt) → should stay.
    const convId3 = await conversation(user.organizationId, user.userId);
    const oldRunning = await beginTurn(user, convId3, 'key-old-running-live');
    await dataSource.query(
      `UPDATE copilot_turns SET "updatedAt" = now() - interval '100 days',
       "leaseExpiresAt" = now() + interval '30 seconds' WHERE id = $1`,
      [oldRunning.turn.id],
    );

    // Recent COMPLETED turn → should stay.
    const convId4 = await conversation(user.organizationId, user.userId);
    const recentCompleted = await beginTurn(
      user,
      convId4,
      'key-recent-completed',
    );
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'COMPLETED', "leaseExpiresAt" = NULL WHERE id = $1`,
      [recentCompleted.turn.id],
    );

    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000); // 90 days ago
    const deleted = await repo.deleteOldFinished(cutoff);
    expect(deleted).toBe(2); // old completed + old interrupted

    // Verify which rows remain.
    const remaining = await dataSource.query(
      'SELECT id, status FROM copilot_turns ORDER BY "createdAt"',
    );
    const remainingIds = remaining.map((r: { id: string }) => r.id);
    expect(remainingIds).not.toContain(oldCompleted.turn.id);
    expect(remainingIds).not.toContain(oldInterrupted.turn.id);
    expect(remainingIds).toContain(oldRunning.turn.id);
    expect(remainingIds).toContain(recentCompleted.turn.id);
  });

  it('rolls the migration back cleanly and can run it again', async () => {
    const exists = async () =>
      (await dataSource.query(`SELECT to_regclass('copilot_turns') AS t`))[0]
        .t !== null;
    await migrate('down');
    await expect(exists()).resolves.toBe(false);
    await migrate('up');
    await migrate('up');
    await expect(exists()).resolves.toBe(true);
  });
});
