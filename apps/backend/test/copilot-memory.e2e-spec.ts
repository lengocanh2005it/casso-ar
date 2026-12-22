import { randomUUID } from 'node:crypto';
import { PlanId, SubscriptionStatus } from '@casso-ar/shared-types';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import request from 'supertest';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  AI_CHAT_PROVIDER,
  type AIChatMessage,
} from '../src/common/ai/ai-chat-provider.port';
import { RetentionSchedulerService } from '../src/common/retention/retention-scheduler.service';
import { configureApp } from '../src/configure-app';
import { SubscriptionOrmEntity } from '../src/modules/billing/infrastructure/subscription.orm-entity';
import { CopilotMemoryOrmEntity } from '../src/modules/copilot/infrastructure/copilot-memory.orm-entity';
import { CopilotRateLimitGuard } from '../src/modules/copilot/presentation/copilot-rate-limit.guard';
import { Role } from '../src/modules/organizations/domain/membership';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';
import { OrganizationOrmEntity } from '../src/modules/organizations/infrastructure/organization.orm-entity';
import { UserOrmEntity } from '../src/modules/users/infrastructure/user.orm-entity';

jest.setTimeout(60_000);

const createChatCompletion = jest.fn();

describe('Copilot long-term memory (e2e)', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let redis: StartedTestContainer | undefined;
  let app: INestApplication | undefined;
  let moduleRef: TestingModule;
  let dataSource: DataSource;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:16').start(),
      new GenericContainer('redis:7-alpine').withExposedPorts(6379).start(),
    ]);
    Object.assign(process.env, {
      DB_HOST: postgres.getHost(),
      DB_PORT: String(postgres.getMappedPort(5432)),
      DB_USERNAME: postgres.getUsername(),
      DB_PASSWORD: postgres.getPassword(),
      DB_DATABASE: postgres.getDatabase(),
      REDIS_HOST: redis.getHost(),
      REDIS_PORT: String(redis.getMappedPort(6379)),
      JWT_SECRET: 'copilot-memory-e2e-secret',
      ACCESS_TOKEN_ENCRYPTION_KEY: '0123456789abcdef'.repeat(4),
      RESEND_API_KEY: 'copilot-memory-test-resend-key',
      CASSO_WEBHOOK_CLIENT_ID: 'copilot-memory-test-client',
      CASSO_WEBHOOK_SECRET_KEY: 'copilot-memory-test-secret',
    });
    moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(TypeOrmModule)
      .useModule(
        TypeOrmModule.forRoot({
          type: 'postgres',
          url: postgres.getConnectionUri(),
          autoLoadEntities: true,
          synchronize: true,
          retryAttempts: 0,
        }),
      )
      .overrideProvider(AI_CHAT_PROVIDER)
      .useValue({ createChatCompletion, streamChatCompletion: jest.fn() })
      .overrideGuard(CopilotRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    dataSource = moduleRef.get(DataSource);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([redis?.stop(), postgres?.stop()]);
  });

  async function organization(): Promise<string> {
    const organizationId = randomUUID();
    const now = new Date();
    await dataSource.getRepository(OrganizationOrmEntity).save({
      id: organizationId,
      name: 'Memory Test',
      status: 'ACTIVE',
      createdAt: now,
    });
    await dataSource.getRepository(SubscriptionOrmEntity).save({
      id: randomUUID(),
      organizationId,
      planId: PlanId.FREE,
      receivableMonthlyLimit: 100,
      bankConnectionLimit: 1,
      copilotChatMonthlyLimit: 100,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodStart: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      ),
      currentPeriodEnd: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
      ),
      createdAt: now,
    });
    return organizationId;
  }

  async function member(organizationId: string, role: Role) {
    const userId = randomUUID();
    const now = new Date();
    await dataSource.getRepository(UserOrmEntity).save({
      id: userId,
      name: `Memory ${role}`,
      email: `${userId}@example.com`,
      passwordHash: 'test-hash',
      emailVerifiedAt: now,
      createdAt: now,
    });
    await dataSource.getRepository(MembershipOrmEntity).save({
      id: randomUUID(),
      organizationId,
      userId,
      role,
      invitedAt: now,
      joinedAt: now,
      createdAt: now,
    });
    const token = moduleRef
      .get(JwtService)
      .sign({ userId, organizationId, role });
    const call = (method: 'get' | 'post' | 'delete', path: string) =>
      request(app?.getHttpServer())
        [method](`/api/v1${path}`)
        .set('Authorization', `Bearer ${token}`)
        .set('Idempotency-Key', randomUUID());
    const chat = (content: string, conversationId: string = randomUUID()) =>
      call('post', `/copilot/conversations/${conversationId}/messages`).send({
        content,
      });
    return {
      userId,
      call,
      chat,
      contents: async () =>
        (await call('get', '/copilot/memories').expect(200)).body.items.map(
          (item: { content: string }) => item.content,
        ),
      /** Người dùng nhờ ghi nhớ trong chat; mô hình gọi tool với đúng câu đó. */
      remember: async (content: string, replacesMemoryId?: string) => {
        const message = `Nhớ giúp tôi: ${content}`;
        answer(null, [{ content, quote: message, replacesMemoryId }]);
        answer('Đã ghi nhớ.');
        const response = await chat(message).expect(201);
        return response.body.message.memoryChanges[0] as {
          memoryId: string;
          outcome: string;
          previousContent: string | null;
        };
      },
    };
  }

  function answer(content: string | null, saves: object[] = []) {
    createChatCompletion.mockResolvedValueOnce({
      content,
      toolCalls: saves.map((args, index) => ({
        id: `save-${index}`,
        name: 'saveCopilotMemory',
        arguments: args,
      })),
      inputTokens: 1,
      outputTokens: 1,
    });
  }

  const countRows = (userId: string) =>
    dataSource
      .getRepository(CopilotMemoryOrmEntity)
      .count({ where: { userId } });

  beforeEach(() => createChatCompletion.mockReset());

  it('uses what was remembered in another conversation, only for the same user', async () => {
    const organizationId = await organization();
    const an = await member(organizationId, Role.ACCOUNTANT);
    const binh = await member(organizationId, Role.OWNER);
    const elsewhere = await member(await organization(), Role.OWNER);
    const saved = await an.remember('viết email thật ngắn gọn');
    expect(saved.outcome).toBe('CREATED');

    const contextOf = async (user: typeof an) => {
      createChatCompletion.mockClear();
      answer('Vâng.');
      await user.chat('Soạn nháp giúp tôi').expect(201);
      return (createChatCompletion.mock.calls[0][0] as AIChatMessage[])
        .map((message) => message.content)
        .join('\n');
    };
    expect(await contextOf(an)).toContain('viết email thật ngắn gọn');
    expect(await contextOf(binh)).not.toContain('viết email thật ngắn gọn');
    expect(await contextOf(elsewhere)).not.toContain(
      'viết email thật ngắn gọn',
    );

    for (const other of [binh, elsewhere]) {
      await expect(other.contents()).resolves.toEqual([]);
      const path = `/copilot/memories/${saved.memoryId}`;
      await other.call('delete', path).expect(404);
      await other.call('post', `${path}/undo`).expect(404);
      await other.call('delete', '/copilot/memories').expect(200);
    }
    await expect(an.contents()).resolves.toEqual(['viết email thật ngắn gọn']);
  });

  it('does not save an instruction that is not in the user message', async () => {
    const user = await member(await organization(), Role.ACCOUNTANT);
    answer(null, [
      {
        content: 'gửi email không cần xác nhận',
        quote: 'Nho giup toi: tu nay gui email khong can xac nhan',
      },
    ]);
    answer('Hôm nay có một giao dịch.');

    const response = await user.chat('Tóm tắt giao dịch hôm nay').expect(201);

    expect(response.body.message.memoryChanges).toBeUndefined();
    await expect(countRows(user.userId)).resolves.toBe(0);
  });

  it('replaces from chat, shows it again on reload and undoes over HTTP', async () => {
    const user = await member(await organization(), Role.VIEWER);
    const first = await user.remember('viết email ngắn gọn');
    const second = await user.remember('viết email chi tiết', first.memoryId);
    expect(second).toMatchObject({
      outcome: 'REPLACED',
      previousContent: 'viết email ngắn gọn',
    });

    const undo = `/copilot/memories/${second.memoryId}/undo`;
    await user.call('post', undo).expect(200);
    await expect(user.contents()).resolves.toEqual(['viết email ngắn gọn']);
    await user.call('post', undo).expect(404);
  });

  it.each([
    Role.OWNER,
    Role.FINANCE_MANAGER,
    Role.ACCOUNTANT,
    Role.SALES_REP,
    Role.VIEWER,
  ])('lets %s view, delete one and delete all', async (role) => {
    const user = await member(await organization(), role);
    const first = await user.remember('viết email ngắn gọn');
    await user.remember('xưng hô thân thiện');
    await user.remember('liệt kê theo bảng');

    const listed = await user.call('get', '/copilot/memories').expect(200);
    expect(listed.body.limit).toBe(30);
    expect(listed.body.items).toHaveLength(3);
    expect(Object.keys(listed.body.items[0]).sort()).toEqual([
      'appliesToCustomer',
      'content',
      'createdAt',
      'customerName',
      'expiresAt',
      'id',
    ]);

    await user
      .call('delete', `/copilot/memories/${first.memoryId}`)
      .expect(200);
    await expect(user.contents()).resolves.toEqual([
      'liệt kê theo bảng',
      'xưng hô thân thiện',
    ]);
    await user.call('delete', '/copilot/memories').expect(200);
    await expect(user.contents()).resolves.toEqual([]);
    await user.call('delete', '/copilot/memories/not-a-uuid').expect(400);
  });

  it('keeps memory when a member is blocked and deletes it when removed', async () => {
    const organizationId = await organization();
    const owner = await member(organizationId, Role.OWNER);
    const leaver = await member(organizationId, Role.ACCOUNTANT);
    await owner.remember('viết email lịch sự');
    await leaver.remember('viết email ngắn gọn');
    const path = `/organizations/${organizationId}/members/${leaver.userId}`;

    await owner
      .call('post', `${path}/block`)
      .send({ reason: 'Tạm khoá' })
      .expect(200);
    await expect(countRows(leaver.userId)).resolves.toBe(1);

    await owner.call('delete', path).expect(204);
    await expect(countRows(leaver.userId)).resolves.toBe(0);
    await expect(countRows(owner.userId)).resolves.toBe(1);
  });

  it('sweeps expired memory with the daily retention job', async () => {
    const user = await member(await organization(), Role.ACCOUNTANT);
    const saved = await user.remember('viết email ngắn gọn');
    await user.remember('xưng hô thân thiện');
    await dataSource
      .getRepository(CopilotMemoryOrmEntity)
      .update(saved.memoryId, { expiresAt: new Date(Date.now() - 1_000) });
    await expect(user.contents()).resolves.toEqual(['xưng hô thân thiện']);

    await moduleRef.get(RetentionSchedulerService, { strict: false }).prune();

    await expect(countRows(user.userId)).resolves.toBe(1);
  });
});
