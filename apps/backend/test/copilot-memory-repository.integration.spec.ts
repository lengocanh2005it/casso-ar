import { randomUUID } from 'node:crypto';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { DataSource } from 'typeorm';
import { ErrorCode } from '../src/common/errors/error-code';
import { TenantContextService } from '../src/common/tenancy/tenant-context';
import { AddCopilotMemories20261222000000 } from '../src/database/migrations/20261222000000-add-copilot-memories';
import { SaveCopilotMemoryUseCase } from '../src/modules/copilot/application/save-copilot-memory.usecase';
import { UndoCopilotMemoryUseCase } from '../src/modules/copilot/application/undo-copilot-memory.usecase';
import { CopilotMemoryOrmEntity } from '../src/modules/copilot/infrastructure/copilot-memory.orm-entity';
import { TypeOrmCopilotMemoryRepository } from '../src/modules/copilot/infrastructure/typeorm-copilot-memory.repository';
import { CustomerGroup } from '../src/modules/customers/domain/customer-group';
import { CustomerOrmEntity } from '../src/modules/customers/infrastructure/customer.orm-entity';
import { TypeOrmCustomerRepository } from '../src/modules/customers/infrastructure/typeorm-customer.repository';
import { Role } from '../src/modules/organizations/domain/membership';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';
import { ReceivableOrmEntity } from '../src/modules/receivables/infrastructure/receivable.orm-entity';

jest.setTimeout(60_000);

const DAY = 86_400_000;

// Bảng copilot_memories ở đây do chính migration tạo, không phải synchronize.
describe('Copilot memory on real Postgres', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let dataSource: DataSource;
  let repo: TypeOrmCopilotMemoryRepository;
  let save: SaveCopilotMemoryUseCase;
  let undo: UndoCopilotMemoryUseCase;
  const migration = new AddCopilotMemories20261222000000();
  const tenant = new TenantContextService();

  beforeAll(async () => {
    postgres = await new PostgreSqlContainer('postgres:16').start();
    dataSource = await new DataSource({
      type: 'postgres',
      url: postgres.getConnectionUri(),
      entities: [
        CopilotMemoryOrmEntity,
        CustomerOrmEntity,
        MembershipOrmEntity,
        ReceivableOrmEntity,
      ],
      synchronize: true,
    }).initialize();
    await dataSource.query('DROP TABLE "copilot_memories"');
    await migrate('up');

    repo = new TypeOrmCopilotMemoryRepository(
      dataSource.getRepository(CopilotMemoryOrmEntity),
      dataSource,
      tenant,
    );
    save = new SaveCopilotMemoryUseCase(
      repo,
      new TypeOrmCustomerRepository(
        dataSource.getRepository(CustomerOrmEntity),
        tenant,
      ),
      dataSource,
      tenant,
    );
    undo = new UndoCopilotMemoryUseCase(repo, dataSource, tenant);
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
      owner: { organizationId, userId },
      as,
      remember: (content: string, extra: Record<string, unknown> = {}) =>
        as(() =>
          save.execute({
            content,
            quote: `nhớ giúp tôi ${content}`,
            userMessage: `Nhớ giúp tôi ${content}`,
            ...extra,
          }),
        ),
      list: (now = new Date()) =>
        as(() =>
          repo.listActive(
            { organizationId, userId },
            role === Role.SALES_REP ? userId : null,
            now,
          ),
        ),
    };
  }

  async function customer(organizationId: string, name: string) {
    const id = randomUUID();
    await dataSource.getRepository(CustomerOrmEntity).save({
      id,
      organizationId,
      name,
      taxCode: id,
      email: 'ap@example.com',
      phone: '',
      defaultPaymentTermDays: 30,
      creditLimit: 0,
      priority: 0,
      customerGroup: Object.values(CustomerGroup)[0],
      createdAt: new Date(),
    });
    return id;
  }

  async function assign(
    organizationId: string,
    customerId: string,
    salesRepresentativeId: string | null,
  ) {
    await dataSource.query(
      `DELETE FROM receivables WHERE "organizationId" = $1 AND "customerId" = $2`,
      [organizationId, customerId],
    );
    await dataSource.getRepository(ReceivableOrmEntity).insert({
      id: randomUUID(),
      organizationId,
      customerId,
      invoiceId: randomUUID(),
      originalAmount: 1000,
      paidAmount: 0,
      status: 'OPEN' as never,
      dueDate: new Date(),
      salesRepresentativeId,
      createdAt: new Date(),
    } as never);
  }

  it('gives the migrated table exactly the shape the entity declares', async () => {
    const pending = await dataSource.driver.createSchemaBuilder().log();
    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('never exceeds 30 entries under concurrent writes', async () => {
    const user = await member();
    for (let i = 1; i <= 28; i += 1) {
      await user.remember(`thói quen làm việc thứ ${i}`);
    }

    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) =>
        user.remember(`thói quen ghi đồng thời ${i}`),
      ),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toMatchObject({
          errorCode: ErrorCode.VALIDATION_ERROR,
        });
      }
    }
    await expect(user.list()).resolves.toHaveLength(30);
  });

  it('keeps one entry when the same request is saved twice at once', async () => {
    const user = await member();
    const saved = await Promise.all([
      user.remember('viết email ngắn gọn'),
      user.remember('Viết email ngắn gọn'),
    ]);
    expect(saved.map((s) => s.outcome).sort()).toEqual(['CREATED', 'RENEWED']);
    await expect(user.list()).resolves.toHaveLength(1);
  });

  it('replaces, then undoes back to the previous entry', async () => {
    const user = await member();
    const old = await user.remember('viết email ngắn gọn');
    const next = await user.remember('viết email chi tiết', {
      replacesMemoryId: old.memoryId,
    });
    expect((await user.list()).map((m) => m.content)).toEqual([
      'viết email chi tiết',
    ]);

    await user.as(() => undo.execute(next.memoryId));

    expect(await user.list()).toEqual([
      expect.objectContaining({
        id: old.memoryId,
        content: 'viết email ngắn gọn',
        expiresAt: old.expiresAt,
      }),
    ]);
  });

  it('removes a replaced entry together with the one that replaced it', async () => {
    const user = await member();
    const old = await user.remember('viết email ngắn gọn');
    const next = await user.remember('viết email chi tiết', {
      replacesMemoryId: old.memoryId,
    });

    await expect(
      user.as(() => repo.delete(user.owner, old.memoryId)),
    ).resolves.toBe(false);
    await expect(
      user.as(() => repo.delete(user.owner, next.memoryId)),
    ).resolves.toBe(true);
    await expect(countRows(user.userId)).resolves.toBe(0);
  });

  it('isolates two users of one organization and the same user in two organizations', async () => {
    const a = await member();
    const b = await member(Role.OWNER, a.organizationId);
    const aElsewhere = await member(Role.OWNER, randomUUID(), a.userId);
    const saved = await a.remember('viết email ngắn gọn');

    for (const other of [b, aElsewhere]) {
      await expect(other.list()).resolves.toEqual([]);
      await expect(
        other.as(() => repo.delete(other.owner, saved.memoryId)),
      ).resolves.toBe(false);
      await expect(
        other.as(() => undo.execute(saved.memoryId)),
      ).rejects.toMatchObject({ errorCode: ErrorCode.NOT_FOUND });
      await expect(
        other.remember('viết email chi tiết', {
          replacesMemoryId: saved.memoryId,
        }),
      ).rejects.toMatchObject({ errorCode: ErrorCode.NOT_FOUND });
      await other.as(() => repo.deleteAll(other.owner));
    }
    await expect(
      b.as(() => repo.listActive(aElsewhere.owner, null, new Date())),
    ).rejects.toMatchObject({ errorCode: ErrorCode.TENANT_MISMATCH });
    await expect(a.list()).resolves.toHaveLength(1);
  });

  it('marks customer entries by what the user can see right now', async () => {
    const rep = await member(Role.SALES_REP);
    const mine = await customer(rep.organizationId, 'Công ty Tâm An');
    const other = await customer(rep.organizationId, 'Công ty Khác');
    const foreign = await customer(randomUUID(), 'Tổ chức khác');
    await assign(rep.organizationId, mine, rep.userId);
    await assign(rep.organizationId, other, randomUUID());

    await rep.remember('gọi khách này là Tâm An', { customerId: mine });
    for (const customerId of [other, foreign]) {
      await expect(
        rep.remember('gọi khách này là Bạn', { customerId }),
      ).rejects.toMatchObject({ errorCode: ErrorCode.NOT_FOUND });
    }
    expect(await rep.list()).toEqual([
      expect.objectContaining({
        customerName: 'Công ty Tâm An',
        customerAccessible: true,
      }),
    ]);

    await assign(rep.organizationId, mine, null);
    expect(await rep.list()).toEqual([
      expect.objectContaining({
        customerName: null,
        customerAccessible: false,
      }),
    ]);
  });

  it('ignores expired entries and sweeps them', async () => {
    const user = await member();
    const saved = await user.remember('viết email ngắn gọn');
    const kept = await member();
    await kept.remember('viết email lịch sự');
    await dataSource
      .getRepository(CopilotMemoryOrmEntity)
      .update(saved.memoryId, { expiresAt: new Date(Date.now() - 1000) });

    await expect(user.list()).resolves.toEqual([]);
    await expect(kept.list(new Date(Date.now() + 181 * DAY))).resolves.toEqual(
      [],
    );
    await expect(repo.deleteExpired(new Date())).resolves.toBe(1);
    await expect(countRows(user.userId)).resolves.toBe(0);
    await expect(countRows(kept.userId)).resolves.toBe(1);
  });

  it('leaves nothing behind when a write races with member removal', async () => {
    const user = await member();
    const removal = dataSource.createQueryRunner();
    await removal.connect();
    await removal.startTransaction();
    await removal.manager.delete(MembershipOrmEntity, user.owner);
    await user.as(() => repo.deleteAll(user.owner, removal.manager));

    const racing = user.remember('viết email ngắn gọn');
    const outcome = expect(racing).rejects.toMatchObject({
      errorCode: ErrorCode.FORBIDDEN,
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    await removal.commitTransaction();
    await removal.release();

    await outcome;
    await expect(countRows(user.userId)).resolves.toBe(0);
  });

  it('rolls the migration back cleanly and can run it again', async () => {
    const exists = async () =>
      (await dataSource.query(`SELECT to_regclass('copilot_memories') AS t`))[0]
        .t !== null;
    await migrate('down');
    await expect(exists()).resolves.toBe(false);
    await migrate('up');
    await migrate('up');
    await expect(exists()).resolves.toBe(true);
  });

  function countRows(userId: string): Promise<number> {
    return dataSource
      .getRepository(CopilotMemoryOrmEntity)
      .count({ where: { userId } });
  }
});
