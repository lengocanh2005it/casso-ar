import { randomUUID } from 'node:crypto';
import {
  PlanId,
  ReceivableStatus,
  Role,
  SubscriptionStatus,
} from '@casso-ar/shared-types';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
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
  type AIStreamChunk,
  type AIToolCall,
} from '../src/common/ai/ai-chat-provider.port';
import { TenantContextService } from '../src/common/tenancy/tenant-context';
import { configureApp } from '../src/configure-app';
import { SubscriptionOrmEntity } from '../src/modules/billing/infrastructure/subscription.orm-entity';
import {
  CopilotChatUseCase,
  type CopilotStreamEvent,
} from '../src/modules/copilot/application/copilot-chat.usecase';
import { DraftReminderEmailTool } from '../src/modules/copilot/application/tools/draft-reminder-email.tool';
import { CopilotDraftOrmEntity } from '../src/modules/copilot/infrastructure/copilot-draft.orm-entity';
import { CopilotMessageOrmEntity } from '../src/modules/copilot/infrastructure/copilot-message.orm-entity';
import { CopilotTurnOrmEntity } from '../src/modules/copilot/infrastructure/copilot-turn.orm-entity';
import { CopilotRateLimitGuard } from '../src/modules/copilot/presentation/copilot-rate-limit.guard';
import { CustomerOrmEntity } from '../src/modules/customers/infrastructure/customer.orm-entity';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';
import { ReceivableOrmEntity } from '../src/modules/receivables/infrastructure/receivable.orm-entity';
import { UserOrmEntity } from '../src/modules/users/infrastructure/user.orm-entity';

jest.setTimeout(120_000);

const chunk = (
  content: string | null,
  toolCalls: AIToolCall[] | null = null,
): AIStreamChunk => ({
  contentDelta: content,
  toolCalls,
  inputTokens: 1,
  outputTokens: 1,
});

// One entry per model call.
type Script = (signal?: AbortSignal) => AsyncIterable<AIStreamChunk>;

const script: Script[] = [];
const aiProvider = {
  createChatCompletion: jest.fn(),
  streamChatCompletion: jest.fn(
    (_messages: unknown, _tools: unknown, options?: { signal?: AbortSignal }) =>
      (async function* () {
        const next = script.shift();
        if (!next) throw new Error('The script has no answer left.');
        yield* next(options?.signal);
      })(),
  ),
};
const modelCalls = () => aiProvider.streamChatCompletion.mock.calls.length;

function gate() {
  let open = () => {};
  let reached = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const arrived = new Promise<void>((resolve) => {
    reached = resolve;
  });
  return {
    open,
    arrived,
    wait: () => {
      reached();
      return opened;
    },
  };
}

const says = (text: string): Script =>
  async function* () {
    yield chunk(text);
  };
const calls = (toolCalls: AIToolCall[]): Script =>
  async function* () {
    yield chunk(null, toolCalls);
  };
const fails = (): Script =>
  // biome-ignore lint/correctness/useYield: the provider fails before any chunk
  async function* () {
    throw new Error('provider down');
  };
const hangs = (held: ReturnType<typeof gate>, text: string): Script =>
  async function* () {
    await held.wait();
    yield chunk(text);
  };
// Says something, then hangs until the server aborts the model call.
const hangsUntilAborted = (held: ReturnType<typeof gate>): Script =>
  async function* (signal) {
    yield chunk('Đang soạn');
    const aborted = new Promise<void>((resolve) => {
      if (signal?.aborted) resolve();
      else signal?.addEventListener('abort', () => resolve(), { once: true });
    });
    void held.wait();
    await aborted;
  };

const parse = (text: string) =>
  text
    .split('\n\n')
    .filter((block) => block.startsWith('event: '))
    .map((block) => {
      const [event, data] = block.split('\ndata: ');
      return { event: event.slice('event: '.length), data: JSON.parse(data) };
    });
const last = (response: { text: string }) => parse(response.text).at(-1);

describe('Copilot turn endpoints (integration)', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let redis: StartedTestContainer | undefined;
  let app: INestApplication | undefined;
  let dataSource: DataSource;
  let jwtService: JwtService;
  let draftTool: DraftReminderEmailTool;
  let chat: CopilotChatUseCase;
  let tenant: TenantContextService;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:16').start(),
      new GenericContainer('redis:7-alpine').withExposedPorts(6379).start(),
    ]);
    process.env.DB_HOST = postgres.getHost();
    process.env.DB_PORT = String(postgres.getMappedPort(5432));
    process.env.DB_USERNAME = postgres.getUsername();
    process.env.DB_PASSWORD = postgres.getPassword();
    process.env.DB_DATABASE = postgres.getDatabase();
    process.env.REDIS_HOST = redis.getHost();
    process.env.REDIS_PORT = String(redis.getMappedPort(6379));
    process.env.JWT_SECRET = 'copilot-endpoint-secret';
    process.env.ACCESS_TOKEN_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.RESEND_API_KEY = 'copilot-endpoint-resend-key';
    process.env.CASSO_WEBHOOK_CLIENT_ID = 'copilot-endpoint-client';
    process.env.CASSO_WEBHOOK_SECRET_KEY = 'copilot-endpoint-secret';

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideModule(TypeOrmModule)
      .useModule(
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: postgres.getHost(),
          port: postgres.getMappedPort(5432),
          username: postgres.getUsername(),
          password: postgres.getPassword(),
          database: postgres.getDatabase(),
          autoLoadEntities: true,
          synchronize: true,
          retryAttempts: 0,
        }),
      )
      .overrideProvider(AI_CHAT_PROVIDER)
      .useValue(aiProvider)
      .overrideGuard(CopilotRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0);
    dataSource = moduleRef.get(DataSource);
    jwtService = moduleRef.get(JwtService);
    draftTool = moduleRef.get(DraftReminderEmailTool, { strict: false });
    chat = moduleRef.get(CopilotChatUseCase, { strict: false });
    tenant = moduleRef.get(TenantContextService, { strict: false });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([redis?.stop(), postgres?.stop()]);
  }, 120_000);

  afterEach(() => {
    jest.restoreAllMocks();
    aiProvider.streamChatCompletion.mockClear();
    script.length = 0;
  });

  async function addMember(organizationId: string, role: Role) {
    const userId = randomUUID();
    const now = new Date();
    await dataSource.getRepository(UserOrmEntity).save({
      id: userId,
      name: 'Turn Test User',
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
    return {
      userId,
      token: jwtService.sign({ userId, organizationId, role }),
    };
  }

  async function setUp() {
    const organizationId = randomUUID();
    const customerId = randomUUID();
    const receivableId = randomUUID();
    const conversationId = randomUUID();
    const now = new Date();
    const member = await addMember(organizationId, Role.FINANCE_MANAGER);
    await dataSource.getRepository(CustomerOrmEntity).save({
      id: customerId,
      organizationId,
      name: 'Công ty Copilot',
      taxCode: randomUUID().slice(0, 13),
      email: `customer-${customerId}@example.com`,
      phone: '0900000000',
      defaultPaymentTermDays: 30,
      creditLimit: 100_000_000,
      priority: 1,
      createdAt: now,
    });
    await dataSource.getRepository(ReceivableOrmEntity).save({
      id: receivableId,
      organizationId,
      customerId,
      invoiceId: null,
      originalAmount: 1_000_000,
      paidAmount: 0,
      dueDate: new Date('2026-08-01T00:00:00.000Z'),
      status: ReceivableStatus.OPEN,
      salesRepresentativeId: member.userId,
      createdAt: now,
      closedAt: null,
    });
    await dataSource.getRepository(SubscriptionOrmEntity).save({
      id: randomUUID(),
      organizationId,
      planId: PlanId.FREE,
      receivableMonthlyLimit: 100,
      bankConnectionLimit: 1,
      copilotChatMonthlyLimit: 50,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodStart: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      ),
      currentPeriodEnd: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
      ),
      createdAt: now,
    });

    const base = `/api/v1/copilot/conversations/${conversationId}`;
    const server = () => app?.getHttpServer();
    const post = (path: string, body: object, token = member.token) =>
      request(server())
        .post(`${base}${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
    // supertest sends only on then(), so these start the request at once.
    const ask = (content: string, key: string) =>
      post('/messages/stream', { content })
        .set('Idempotency-Key', key)
        .then((response) => response);
    const resume = (key: string, manual = true, token?: string) =>
      post(`/turns/${key}/resume`, { manual }, token).then((r) => r);
    const rerun = (key: string, token?: string) =>
      post(`/turns/${key}/rerun`, {}, token).then((r) => r);
    const stop = (key: string, token?: string) =>
      post('/messages/stream/stop', { turnKey: key }, token).then((r) => r);
    const state = (token = member.token) =>
      request(server())
        .get(`${base}/turn`)
        .set('Authorization', `Bearer ${token}`)
        .then((r) => r);
    const questions = () =>
      dataSource.getRepository(CopilotMessageOrmEntity).count({
        where: { organizationId, conversationId, role: 'USER' },
      });
    const quotaUsed = async () =>
      (
        await request(server())
          .get('/api/v1/copilot/usage')
          .set('Authorization', `Bearer ${member.token}`)
      ).body.turnsUsed as number;
    const drafts = () =>
      dataSource
        .getRepository(CopilotDraftOrmEntity)
        .count({ where: { organizationId } });
    const row = (turnKey: string) =>
      dataSource
        .getRepository(CopilotTurnOrmEntity)
        .findOneByOrFail({ conversationId, turnKey });
    // Puts a timestamp of the turn in the past, by the database clock.
    const lapse = (turnKey: string, ...columns: string[]) =>
      dataSource.query(
        `UPDATE copilot_turns SET ${columns
          .map((column) => `"${column}" = now() - interval '1 second'`)
          .join(', ')} WHERE "conversationId" = $1 AND "turnKey" = $2`,
        [conversationId, turnKey],
      );
    const draftCall: AIToolCall = {
      id: 'draft-call',
      name: 'draftReminderEmail',
      arguments: {
        receivableId,
        subject: 'Nhắc thanh toán',
        bodyHtml: '<p>Vui lòng thanh toán.</p>',
      },
    };
    // A turn that wrote its draft and then lost the model.
    const failedTurn = async (key: string = randomUUID()) => {
      script.push(calls([draftCall]), fails());
      const response = await ask('Soạn nháp nhắc thanh toán', key);
      expect(last(response)?.event).toBe('error');
      return key;
    };

    return {
      organizationId,
      userId: member.userId,
      conversationId,
      ask,
      resume,
      rerun,
      stop,
      state,
      questions,
      quotaUsed,
      drafts,
      row,
      lapse,
      draftCall,
      failedTurn,
    };
  }

  it('1. answers one of two questions asked at once and stores only that one', async () => {
    const s = await setUp();
    const held = gate();
    script.push(hangs(held, 'Đã trả lời.'));

    const both = [
      s.ask('Câu hỏi một', randomUUID()),
      s.ask('Câu hỏi hai', randomUUID()),
    ];
    const refused = await Promise.race(both);
    held.open();
    const responses = await Promise.all(both);

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      errorCode: 'CONFLICT',
      details: { reason: 'TURN_RUNNING' },
    });
    const answered = responses.find((response) => response !== refused);
    expect(answered?.status).toBeLessThan(300);
    expect(answered && last(answered)?.event).toBe('done');
    expect(await s.questions()).toBe(1);
    expect(await s.quotaUsed()).toBe(1);
    expect(modelCalls()).toBe(1);
  });

  it('2. gives the same result for a repeated request without calling the model', async () => {
    const s = await setUp();
    const key = randomUUID();
    script.push(calls([s.draftCall]), says('Đã soạn nháp.'));
    const first = await s.ask('Soạn nháp nhắc thanh toán', key);

    const again = await s.ask('Soạn nháp nhắc thanh toán', key);

    expect(last(first)?.event).toBe('done');
    // The replay reads the draft output back from jsonb, which orders keys.
    expect(parse(again.text)).toEqual([last(first)]);
    expect(modelCalls()).toBe(2);
    expect(await s.drafts()).toBe(1);
    expect(await s.questions()).toBe(1);
  });

  it('3. resumes a crashed turn over HTTP without running its finished tool again', async () => {
    const s = await setUp();
    const key = randomUUID();
    const tool = jest.spyOn(draftTool, 'execute');
    const held = gate();
    script.push(calls([s.draftCall]), hangs(held, 'Người cũ.'));
    const dead = s.ask('Soạn nháp nhắc thanh toán', key);
    await held.arrived;
    // The process that ran it is as good as dead: nothing renews its lease.
    await s.lapse(key, 'leaseExpiresAt');
    expect((await s.state()).body).toMatchObject({
      status: 'CRASHED',
      canAutoResume: true,
    });
    script.push(says('Đã soạn nháp.'));

    const resumed = await s.resume(key, false);
    held.open();

    expect(last(resumed)?.event).toBe('done');
    expect(last(resumed)?.data.message.content).toBe('Đã soạn nháp.');
    expect(last(await dead)?.data.errorCode).toBe('CONFLICT');
    expect(tool).toHaveBeenCalledTimes(1);
    expect(await s.drafts()).toBe(1);
    expect(await s.questions()).toBe(1);
    expect(await s.quotaUsed()).toBe(1);
  });

  it('4. streams to one of two resumes at once and refuses the other with TURN_RUNNING', async () => {
    const s = await setUp();
    const key = await s.failedTurn();
    const held = gate();
    script.push(hangs(held, 'Đã soạn nháp.'));

    const both = [s.resume(key), s.resume(key)];
    const refused = await Promise.race(both);
    held.open();
    const responses = await Promise.all(both);

    expect(refused.status).toBe(409);
    expect(refused.body.details).toEqual({ reason: 'TURN_RUNNING' });
    const streamed = responses.find((response) => response !== refused);
    expect(streamed && last(streamed)?.event).toBe('done');
    expect(modelCalls()).toBe(3);
  });

  it('5. reruns only an expired turn and resumes only an unexpired one', async () => {
    const s = await setUp();
    const key = await s.failedTurn();

    const early = await s.rerun(key);
    expect(early.status).toBe(409);
    expect(early.body.details).toEqual({ reason: 'TURN_NOT_EXPIRED' });

    await s.lapse(key, 'checkpointExpiresAt');
    const late = await s.resume(key);
    expect(late.status).toBe(409);
    expect(late.body.details).toEqual({ reason: 'TURN_EXPIRED' });

    script.push(says('Chạy lại xong.'));
    const rerun = await s.rerun(key);

    expect(last(rerun)?.data.message.content).toBe('Chạy lại xong.');
    expect((await s.row(key)).status).toBe('COMPLETED');
    expect(await s.questions()).toBe(1);
    expect(await s.quotaUsed()).toBe(1);
  });

  it('6. refuses another user, another organization and a changed role', async () => {
    const s = await setUp();
    const key = await s.failedTurn();
    const colleague = await addMember(s.organizationId, Role.FINANCE_MANAGER);
    const stranger = await addMember(randomUUID(), Role.FINANCE_MANAGER);

    for (const { token } of [colleague, stranger]) {
      expect((await s.resume(key, true, token)).status).toBe(404);
      expect((await s.rerun(key, token)).status).toBe(404);
      expect((await s.stop(key, token)).body).toEqual({ stopped: false });
      expect((await s.state(token)).text).toBe('null');
    }

    const demoted = jwtService.sign({
      userId: s.userId,
      organizationId: s.organizationId,
      role: Role.ACCOUNTANT,
    });
    await dataSource
      .getRepository(MembershipOrmEntity)
      .update(
        { organizationId: s.organizationId, userId: s.userId },
        { role: Role.ACCOUNTANT },
      );
    const changed = await s.resume(key, true, demoted);

    expect(changed.status).toBe(409);
    expect(changed.body.details).toEqual({ reason: 'TURN_ROLE_CHANGED' });
    expect(modelCalls()).toBe(2);
  });

  it('7. never runs a stopped turn again and keeps its draft', async () => {
    const s = await setUp();
    const key = randomUUID();
    const held = gate();
    script.push(calls([s.draftCall]), hangsUntilAborted(held));
    const running = s.ask('Soạn nháp nhắc thanh toán', key);
    await held.arrived;

    expect((await s.stop(key)).body).toEqual({ stopped: true });
    const ended = await running;
    const resumed = await s.resume(key);
    const rerun = await s.rerun(key);

    expect((await s.row(key)).status).toBe('STOPPED');
    for (const response of [resumed, rerun]) {
      expect(parse(response.text)).toHaveLength(1);
      expect(last(response)?.event).toBe(last(ended)?.event);
    }
    expect(modelCalls()).toBe(2);
    expect(await s.drafts()).toBe(1);
  });

  it('8. cancels a failed turn and clears its checkpoint when a new question comes', async () => {
    const s = await setUp();
    const key = await s.failedTurn();
    expect((await s.row(key)).checkpoint).not.toBeNull();
    script.push(says('Câu trả lời mới.'));

    const answered = await s.ask('Câu hỏi khác', randomUUID());

    expect(last(answered)?.event).toBe('done');
    expect(await s.row(key)).toMatchObject({
      status: 'CANCELLED',
      checkpoint: null,
    });
    const old = await s.resume(key);
    expect(parse(old.text)).toEqual([]);
    expect(old.status).toBe(409);
    expect(old.body.details).toEqual({ reason: 'TURN_CANCELLED' });
  });

  describe('9. Stop', () => {
    it('stops a turn nobody runs any more', async () => {
      const s = await setUp();
      const key = await s.failedTurn();

      expect((await s.stop(key)).body).toEqual({ stopped: true });

      expect(await s.row(key)).toMatchObject({
        status: 'STOPPED',
        checkpoint: null,
      });
    });

    it('reaches a turn this process only knows through its row', async () => {
      const s = await setUp();
      const key = randomUUID();
      const held = gate();
      script.push(hangsUntilAborted(held));
      // Run outside the controller: it is not in the registry, as if another
      // instance ran it.
      const user = {
        userId: s.userId,
        organizationId: s.organizationId,
        role: Role.FINANCE_MANAGER,
      };
      const input = {
        conversationId: s.conversationId,
        userMessage: 'Xin chào',
      };
      const elsewhere = tenant.run(user, async () => {
        const turn = await chat.persistUserMessage(input, user, {
          turnKey: key,
          role: user.role,
        });
        const events: CopilotStreamEvent[] = [];
        for await (const event of chat.executeStreaming(
          input,
          () => false,
          undefined,
          turn,
        )) {
          events.push(event);
        }
        return events;
      });
      await held.arrived;

      expect((await s.stop(key)).body).toEqual({ stopped: true });
      expect(await s.row(key)).toMatchObject({
        status: 'RUNNING',
        stopRequested: true,
      });

      // The owner's heartbeat (every 10 s) picks the request up.
      // There was text already, so the stopped turn ends with it saved.
      expect((await elsewhere).at(-1)).toMatchObject({
        type: 'done',
        message: { content: 'Đang soạn', isPartial: true },
      });
      expect((await s.row(key)).status).toBe('STOPPED');
    });
  });

  it('10. reports every status of the latest turn and no internal field', async () => {
    const s = await setUp();
    const shows = async (
      status: string,
      turnKey: string,
      errorCode: string | null = null,
      canAutoResume = false,
    ) => {
      const response = await s.state();
      expect(response.status).toBe(200);
      // toEqual on the whole body: nothing else may be in it.
      expect(response.body).toEqual({
        turnKey,
        status,
        errorCode,
        canAutoResume,
      });
    };

    const none = await s.state();
    expect([none.status, none.text]).toEqual([200, 'null']);

    const held = gate();
    const first = randomUUID();
    script.push(hangs(held, 'Xong.'));
    const running = s.ask('Câu một', first);
    await held.arrived;
    await shows('RUNNING', first);
    held.open();
    await running;
    await shows('COMPLETED', first);

    const second = await s.failedTurn();
    const failed = await s.state();
    expect(failed.body.errorCode).toEqual(expect.any(String));
    await shows('FAILED', second, failed.body.errorCode);
    await s.lapse(second, 'checkpointExpiresAt');
    await shows('EXPIRED', second, failed.body.errorCode);

    // A crash: still RUNNING in the row, but its lease is over.
    await dataSource.query(
      `UPDATE copilot_turns
       SET status = 'RUNNING', "errorCode" = NULL,
           "leaseExpiresAt" = now() - interval '1 second',
           "checkpointExpiresAt" = now() + interval '5 minutes'
       WHERE "turnKey" = $1`,
      [second],
    );
    await shows('CRASHED', second, null, true);
    await dataSource.query(
      `UPDATE copilot_turns SET "autoResumeCount" = 2 WHERE "turnKey" = $1`,
      [second],
    );
    await shows('CRASHED', second, null, false);

    await s.stop(second);
    await shows('STOPPED', second);
    await dataSource.query(
      `UPDATE copilot_turns SET status = 'CANCELLED' WHERE "turnKey" = $1`,
      [second],
    );
    await shows('CANCELLED', second);
  });
});
