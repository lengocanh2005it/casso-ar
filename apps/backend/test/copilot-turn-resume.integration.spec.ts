import { randomUUID } from 'node:crypto';
import { ReceivableStatus, Role } from '@casso-ar/shared-types';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  AI_CHAT_PROVIDER,
  type AIChatMessage,
  type AIStreamChunk,
  type AIToolCall,
} from '../src/common/ai/ai-chat-provider.port';
import { TenantContextService } from '../src/common/tenancy/tenant-context';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ICopilotConversationRepository,
} from '../src/modules/copilot/application/conversation-repository.port';
import {
  CopilotChatUseCase,
  type CopilotStreamEvent,
} from '../src/modules/copilot/application/copilot-chat.usecase';
import {
  COPILOT_TURN_REPOSITORY,
  type ICopilotTurnRepository,
} from '../src/modules/copilot/application/copilot-turn-repository.port';
import { DraftReminderEmailTool } from '../src/modules/copilot/application/tools/draft-reminder-email.tool';
import type { CopilotTurn } from '../src/modules/copilot/domain/copilot-turn';
import { CopilotDraftOrmEntity } from '../src/modules/copilot/infrastructure/copilot-draft.orm-entity';
import { CopilotMessageOrmEntity } from '../src/modules/copilot/infrastructure/copilot-message.orm-entity';
import { CopilotPendingActionOrmEntity } from '../src/modules/copilot/infrastructure/copilot-pending-action.orm-entity';
import { CopilotTurnOrmEntity } from '../src/modules/copilot/infrastructure/copilot-turn.orm-entity';
import { CustomerOrmEntity } from '../src/modules/customers/infrastructure/customer.orm-entity';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';
import { ReceivableOrmEntity } from '../src/modules/receivables/infrastructure/receivable.orm-entity';

jest.setTimeout(120_000);

const INPUT_TEXT = 'Soạn nháp nhắc thanh toán';

const chunk = (
  content: string | null,
  toolCalls: AIToolCall[] | null = null,
): AIStreamChunk => ({
  contentDelta: content,
  toolCalls,
  inputTokens: 1,
  outputTokens: 1,
});

type Script = (
  messages: AIChatMessage[],
) => AIStreamChunk[] | Promise<AIStreamChunk[]>;

const script: Script[] = [];
const modelInputs: AIChatMessage[][] = [];
const aiProvider = {
  createChatCompletion: jest.fn(),
  streamChatCompletion: jest.fn((messages: AIChatMessage[]) => {
    const next = script.shift();
    modelInputs.push(structuredClone(messages));
    return (async function* () {
      if (!next) throw new Error('The script has no answer left.');
      yield* await next(messages);
    })();
  }),
};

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

describe('Copilot turn resume (integration)', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let redis: StartedTestContainer | undefined;
  let app: INestApplication | undefined;
  let dataSource: DataSource;
  let chat: CopilotChatUseCase;
  let turns: ICopilotTurnRepository;
  let conversations: ICopilotConversationRepository;
  let draftTool: DraftReminderEmailTool;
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
    process.env.JWT_SECRET = 'copilot-turn-secret';
    process.env.ACCESS_TOKEN_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.RESEND_API_KEY = 'copilot-turn-resend-key';
    process.env.CASSO_WEBHOOK_CLIENT_ID = 'copilot-turn-client';
    process.env.CASSO_WEBHOOK_SECRET_KEY = 'copilot-turn-secret';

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
          extra: { max: 2, connectionTimeoutMillis: 5_000 },
        }),
      )
      .overrideProvider(AI_CHAT_PROVIDER)
      .useValue(aiProvider)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    dataSource = moduleRef.get(DataSource);
    chat = moduleRef.get(CopilotChatUseCase, { strict: false });
    turns = moduleRef.get(COPILOT_TURN_REPOSITORY, { strict: false });
    conversations = moduleRef.get(COPILOT_CONVERSATION_REPOSITORY, {
      strict: false,
    });
    draftTool = moduleRef.get(DraftReminderEmailTool, { strict: false });
    tenant = moduleRef.get(TenantContextService, { strict: false });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([redis?.stop(), postgres?.stop()]);
  }, 120_000);

  afterEach(() => {
    jest.restoreAllMocks();
    script.length = 0;
    modelInputs.length = 0;
  });

  async function setUp(receivableCount = 1, userMessage = INPUT_TEXT) {
    const organizationId = randomUUID();
    const userId = randomUUID();
    const customerId = randomUUID();
    const conversationId = randomUUID();
    const now = new Date();
    await dataSource.getRepository(MembershipOrmEntity).save({
      id: randomUUID(),
      organizationId,
      userId,
      role: Role.FINANCE_MANAGER,
      invitedAt: now,
      joinedAt: now,
      createdAt: now,
    });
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
    const receivableIds: string[] = [];
    for (let index = 0; index < receivableCount; index += 1) {
      const id = randomUUID();
      receivableIds.push(id);
      await dataSource.getRepository(ReceivableOrmEntity).save({
        id,
        organizationId,
        customerId,
        invoiceId: null,
        originalAmount: 1_000_000 + index,
        paidAmount: 0,
        dueDate: new Date('2026-08-01T00:00:00.000Z'),
        status: ReceivableStatus.OPEN,
        salesRepresentativeId: userId,
        createdAt: now,
        closedAt: null,
      });
    }

    const user = { userId, organizationId, role: Role.FINANCE_MANAGER };
    const as = <T>(work: () => Promise<T>) => tenant.run(user, work);
    const owner = { organizationId, userId, conversationId };
    const turnKey = randomUUID();
    const begun = await as(async () => {
      await conversations.findOrCreate(conversationId, userId, 'Nhắc nợ');
      const question = await conversations.appendMessage({
        conversationId,
        role: 'USER',
        content: userMessage,
        toolCalls: null,
        createdAt: new Date(),
      });
      return dataSource.transaction((manager) =>
        turns.begin(
          {
            ...owner,
            turnKey,
            userMessageId: question.id,
            role: user.role,
            draftChoice: null,
          },
          manager,
        ),
      );
    });

    const start = (turn: CopilotTurn) =>
      chat.executeStreaming(
        { conversationId, userMessage },
        () => false,
        undefined,
        turn,
      );
    const run = (turn: CopilotTurn) =>
      as(async () => {
        const events: CopilotStreamEvent[] = [];
        for await (const event of start(turn)) events.push(event);
        return events;
      });
    // The process dies when it is about to start round `round`.
    const crashBeforeRound = (turn: CopilotTurn, round: number) =>
      as(async () => {
        const events = start(turn);
        let statuses = 0;
        while (statuses <= round) {
          const next = await events.next();
          if (next.done) throw new Error('The turn ended before the crash.');
          if (next.value.type === 'status') statuses += 1;
        }
        await events.return(undefined);
      });
    const takeOver = async () => {
      await dataSource.query(
        `UPDATE copilot_turns SET "leaseExpiresAt" = now() - interval '1 second' WHERE id = $1`,
        [begun.turn.id],
      );
      const claimed = await as(() =>
        turns.claim(owner, turnKey, { manual: true, role: user.role }),
      );
      if (claimed.kind !== 'CLAIMED') throw new Error(claimed.kind);
      return claimed.turn;
    };

    const where = { organizationId };
    const drafts = () =>
      dataSource.getRepository(CopilotDraftOrmEntity).count({ where });
    const pendingActions = () =>
      dataSource
        .getRepository(CopilotPendingActionOrmEntity)
        .find({ where, order: { createdAt: 'ASC' } });
    const answers = () =>
      dataSource
        .getRepository(CopilotMessageOrmEntity)
        .find({ where: { ...where, role: 'ASSISTANT' } });
    const row = () =>
      dataSource
        .getRepository(CopilotTurnOrmEntity)
        .findOneByOrFail({ id: begun.turn.id });

    return {
      receivableIds,
      turn: begun.turn,
      run,
      crashBeforeRound,
      takeOver,
      drafts,
      pendingActions,
      answers,
      row,
    };
  }

  const draftCall = (receivableId: string): AIToolCall => ({
    id: 'draft-call',
    name: 'draftReminderEmail',
    arguments: {
      receivableId,
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Vui lòng thanh toán.</p>',
    },
  });
  const batchCall = (receivableIds: string[]): AIToolCall => ({
    id: 'batch-call',
    name: 'prepareBatchReminderDrafts',
    arguments: { receivableIds },
  });
  const proposeSend =
    (receivableId: string): Script =>
    (messages) => {
      const draft = JSON.parse(
        messages.filter((message) => message.role === 'tool').at(-1)?.content ??
          '{}',
      ) as { draftId: string };
      return [
        chunk('Đề xuất gửi.', [
          {
            id: 'send-call',
            name: 'sendReminderEmail',
            arguments: { draftId: draft.draftId, receivableId },
          },
        ]),
      ];
    };

  // Holds the draft tool on its `nth` call until the gate opens.
  function holdDraft(nth: number) {
    const held = gate();
    const original = draftTool.execute.bind(draftTool);
    let calls = 0;
    jest.spyOn(draftTool, 'execute').mockImplementation(async (...args) => {
      calls += 1;
      if (calls === nth) await held.wait();
      return original(...args);
    });
    return held;
  }

  it('11. keeps one draft when the process dies after writing it', async () => {
    const s = await setUp();
    script.push(() => [chunk(null, [draftCall(s.receivableIds[0])])]);
    await s.crashBeforeRound(s.turn, 1);
    expect(await s.drafts()).toBe(1);
    script.push(() => [chunk('Đã soạn nháp.')]);

    const events = await s.run(await s.takeOver());

    expect(events.at(-1)?.type).toBe('done');
    expect(await s.drafts()).toBe(1);
    expect(await s.answers()).toHaveLength(1);
    expect(aiProvider.streamChatCompletion).toHaveBeenCalledTimes(2);
  });

  it('12. leaves no draft when its result cannot be saved', async () => {
    const s = await setUp();
    jest
      .spyOn(turns, 'saveToolResult')
      .mockRejectedValueOnce(new Error('write failed'));
    script.push(() => [chunk(null, [draftCall(s.receivableIds[0])])]);
    script.push(() => [chunk('Không soạn được nháp.')]);

    const events = await s.run(s.turn);

    expect(events.at(-1)?.type).toBe('done');
    expect(await s.drafts()).toBe(0);
  });

  it('finishes concurrent drafting turns when the pool has fewer connections than turns', async () => {
    const turnsInFlight = await Promise.all(
      Array.from({ length: 3 }, (_, index) =>
        setUp(1, `${INPUT_TEXT} ${index + 1}`),
      ),
    );
    const receivableByMessage = new Map(
      turnsInFlight.map((turn, index) => [
        `${INPUT_TEXT} ${index + 1}`,
        turn.receivableIds[0],
      ]),
    );
    const response: Script = (messages) => {
      if (messages.some((message) => message.role === 'tool')) {
        return [chunk('Đã soạn nháp.')];
      }
      const userMessage = messages
        .filter((message) => message.role === 'user')
        .at(-1)?.content;
      const receivableId = receivableByMessage.get(userMessage ?? '');
      if (!receivableId) throw new Error('The draft turn has no receivable.');
      return [chunk(null, [draftCall(receivableId)])];
    };
    let resolveAllDraftCalls = () => {};
    const allDraftCalls = new Promise<void>((resolve) => {
      // Release the gate if pool starvation blocks the third call.
      const fallback = setTimeout(resolve, 2_000);
      resolveAllDraftCalls = () => {
        clearTimeout(fallback);
        resolve();
      };
    });
    let draftCallCount = 0;
    const original = draftTool.execute.bind(draftTool);
    jest.spyOn(draftTool, 'execute').mockImplementation(async (...args) => {
      draftCallCount += 1;
      if (draftCallCount === turnsInFlight.length) resolveAllDraftCalls();
      await allDraftCalls;
      return original(...args);
    });
    script.push(
      ...Array.from({ length: turnsInFlight.length * 2 }, () => response),
    );

    const results = await Promise.all(
      turnsInFlight.map((turn) => turn.run(turn.turn)),
    );

    expect(results.every((events) => events.at(-1)?.type === 'done')).toBe(
      true,
    );
    expect(
      await Promise.all(turnsInFlight.map((turn) => turn.drafts())),
    ).toEqual([1, 1, 1]);
  }, 30_000);

  it('13. finishes a batch of 10 after 4 items without duplicates', async () => {
    const s = await setUp(10);
    const held = holdDraft(5);
    script.push(() => [chunk(null, [batchCall(s.receivableIds)])]);
    const dead = s.run(s.turn);
    await held.arrived;
    expect(await s.drafts()).toBe(4);

    const claimed = await s.takeOver();
    jest.restoreAllMocks();
    script.push(() => [chunk('Đã chuẩn bị 10 bản nháp.')]);
    const events = await s.run(claimed);

    expect(await s.drafts()).toBe(10);
    const actions = await s.pendingActions();
    expect(actions.map((action) => action.payload.receivableId)).toEqual(
      s.receivableIds,
    );
    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    expect(
      done.pendingActions.map((action) => action.payload.receivableId),
    ).toEqual(s.receivableIds);
    // The dead process wakes up and finds its turn gone.
    held.open();
    expect((await dead).at(-1)).toEqual({ type: 'taken_over' });
    expect(await s.drafts()).toBe(10);
  });

  describe('14. the old process goes on after another one took over', () => {
    it('writes no draft and no pending action', async () => {
      const s = await setUp(2);
      const held = holdDraft(1);
      script.push(() => [chunk(null, [batchCall(s.receivableIds)])]);
      const old = s.run(s.turn);
      await held.arrived;
      const claimed = await s.takeOver();
      script.push(() => [chunk('Đã chuẩn bị 2 bản nháp.')]);
      await s.run(claimed);

      held.open();

      expect((await old).at(-1)).toEqual({ type: 'taken_over' });
      expect(await s.drafts()).toBe(2);
      expect(await s.pendingActions()).toHaveLength(2);
      expect(await s.answers()).toHaveLength(1);
    });

    it('writes no message', async () => {
      const s = await setUp();
      const held = gate();
      script.push(async () => {
        await held.wait();
        return [chunk('Câu trả lời cũ.')];
      });
      const old = s.run(s.turn);
      await held.arrived;
      const claimed = await s.takeOver();
      script.push(() => [chunk('Câu trả lời mới.')]);
      await s.run(claimed);

      held.open();

      expect((await old).at(-1)).toEqual({ type: 'taken_over' });
      expect((await s.answers()).map((answer) => answer.content)).toEqual([
        'Câu trả lời mới.',
      ]);
    });
  });

  describe('15. finish fails', () => {
    it('leaves no assistant message behind', async () => {
      const s = await setUp();
      jest
        .spyOn(turns, 'finish')
        .mockRejectedValueOnce(new Error('write failed'));
      script.push(() => [chunk('Xin chào.')]);

      const events = await s.run(s.turn);

      expect(events.at(-1)?.type).toBe('error');
      expect(await s.answers()).toEqual([]);
      expect((await s.row()).status).toBe('INTERRUPTED');
    });

    it('leaves no message and no pending action of a send proposal', async () => {
      const s = await setUp();
      jest
        .spyOn(turns, 'finish')
        .mockRejectedValueOnce(new Error('write failed'));
      script.push(() => [chunk(null, [draftCall(s.receivableIds[0])])]);
      script.push(proposeSend(s.receivableIds[0]));

      const events = await s.run(s.turn);

      expect(events.at(-1)?.type).toBe('error');
      expect(await s.answers()).toEqual([]);
      expect(await s.pendingActions()).toEqual([]);
      expect(await s.drafts()).toBe(1);
    });
  });

  it('16. completes a turn with no checkpoint left', async () => {
    const s = await setUp();
    script.push(() => [chunk(null, [draftCall(s.receivableIds[0])])]);
    script.push(proposeSend(s.receivableIds[0]));

    const events = await s.run(s.turn);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type !== 'done') return;
    const turn = await s.row();
    expect(turn.status).toBe('COMPLETED');
    expect(turn.checkpoint).toBeNull();
    expect(turn.assistantMessageId).toBe(done.message.id);
    expect((await s.answers()).map((answer) => answer.id)).toEqual([
      done.message.id,
    ]);
    expect(await s.pendingActions()).toHaveLength(1);
  });
});
