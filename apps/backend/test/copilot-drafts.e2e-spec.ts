import { randomUUID } from 'node:crypto';
import { ReceivableStatus } from '@casso-ar/shared-types';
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
import { AI_CHAT_PROVIDER } from '../src/common/ai/ai-chat-provider.port';
import { configureApp } from '../src/configure-app';
import { CopilotConversationOrmEntity } from '../src/modules/copilot/infrastructure/copilot-conversation.orm-entity';
import { CopilotDraftOrmEntity } from '../src/modules/copilot/infrastructure/copilot-draft.orm-entity';
import { CopilotPendingActionOrmEntity } from '../src/modules/copilot/infrastructure/copilot-pending-action.orm-entity';
import { CustomerOrmEntity } from '../src/modules/customers/infrastructure/customer.orm-entity';
import { InvoiceStatus } from '../src/modules/invoices/domain/invoice';
import { InvoiceOrmEntity } from '../src/modules/invoices/infrastructure/invoice.orm-entity';
import { Role } from '../src/modules/organizations/domain/membership';
import { MembershipOrmEntity } from '../src/modules/organizations/infrastructure/membership.orm-entity';
import { ReceivableOrmEntity } from '../src/modules/receivables/infrastructure/receivable.orm-entity';
import { UserOrmEntity } from '../src/modules/users/infrastructure/user.orm-entity';

jest.setTimeout(60_000);

describe('Copilot drafts list + reopen (e2e)', () => {
  let postgres: StartedPostgreSqlContainer | undefined;
  let redis: StartedTestContainer | undefined;
  let app: INestApplication | undefined;
  let dataSource: DataSource;
  let jwtService: JwtService;
  let token: string;
  const organizationId = randomUUID();
  const userId = randomUUID();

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
    process.env.JWT_SECRET = 'copilot-drafts-e2e-secret';
    process.env.ACCESS_TOKEN_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.RESEND_API_KEY = 'copilot-drafts-test-resend-key';
    process.env.CASSO_WEBHOOK_CLIENT_ID = 'copilot-drafts-test-client';
    process.env.CASSO_WEBHOOK_SECRET_KEY = 'copilot-drafts-test-secret';

    const fakeAiProvider = {
      createChatCompletion: jest.fn(
        async (_messages: unknown, tools: Array<{ name: string }>) => {
          if (tools?.[0]?.name === 'recordRegeneratedDraft') {
            return {
              content: null,
              toolCalls: [
                {
                  id: 'regen-1',
                  name: 'recordRegeneratedDraft',
                  arguments: {
                    subject: 'Payment reminder HD-9',
                    bodyHtml: '<p>Please pay 7.000.000 VND by 20/12/2026.</p>',
                  },
                },
              ],
              inputTokens: 10,
              outputTokens: 5,
            };
          }
          throw new Error('unexpected provider call in drafts e2e');
        },
      ),
      streamChatCompletion: jest.fn(),
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_CHAT_PROVIDER)
      .useValue(fakeAiProvider)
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
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = moduleRef.get(DataSource);
    jwtService = moduleRef.get(JwtService);

    const now = new Date();
    await dataSource.getRepository(UserOrmEntity).save({
      id: userId,
      name: 'Drafts Owner',
      email: `drafts-owner-${organizationId}@example.com`,
      passwordHash: 'hash',
      emailVerifiedAt: now,
      createdAt: now,
    });
    await dataSource.getRepository(MembershipOrmEntity).save({
      id: randomUUID(),
      userId,
      organizationId,
      role: Role.OWNER,
      invitedAt: now,
      joinedAt: now,
      createdAt: now,
    });

    token = jwtService.sign({
      userId,
      organizationId,
      role: Role.OWNER,
    });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([redis?.stop(), postgres?.stop()]);
  });

  async function seedDraft(id: string, createdAt: Date) {
    await dataSource.getRepository(CopilotDraftOrmEntity).save({
      id,
      organizationId,
      userId,
      receivableId: randomUUID(),
      recipientEmail: 'ap@abc.vn',
      subject: `Draft ${id}`,
      bodyHtml: '<p>body</p>',
      createdAt,
    });
  }

  async function seedDraftForReceivable(
    id: string,
    receivableId: string,
    subject: string,
    createdAt: Date,
    ownerUserId = userId,
  ) {
    await dataSource.getRepository(CopilotDraftOrmEntity).save({
      id,
      organizationId,
      userId: ownerUserId,
      receivableId,
      recipientEmail: 'ap@abc.vn',
      subject,
      bodyHtml: '<p>body</p>',
      createdAt,
    });
  }

  async function seedAction(
    draftId: string,
    status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED',
    createdAt: Date,
  ) {
    await dataSource.getRepository(CopilotPendingActionOrmEntity).save({
      id: randomUUID(),
      organizationId,
      conversationId: randomUUID(),
      actionType: 'SEND_REMINDER_EMAIL',
      payload: { draftId, receivableId: randomUUID() },
      status,
      createdAt,
      resolvedAt: status === 'PENDING' ? null : new Date(),
      resolvedByUserId: status === 'PENDING' ? null : userId,
    });
  }

  async function seedReceivableGraph(invoiceNumber = 'HD-9') {
    const now = new Date();
    const customerId = randomUUID();
    const invoiceId = randomUUID();
    const receivableId = randomUUID();
    await dataSource.getRepository(CustomerOrmEntity).save({
      id: customerId,
      organizationId,
      name: 'Công ty Alpha',
      taxCode: `TAX-${customerId.slice(0, 8)}`,
      email: 'alpha@example.com',
      phone: '0900000000',
      defaultPaymentTermDays: 30,
      creditLimit: 0,
      priority: 0,
      createdAt: now,
    });
    await dataSource.getRepository(InvoiceOrmEntity).save({
      id: invoiceId,
      organizationId,
      customerId,
      invoiceNumber,
      issueDate: now,
      totalAmount: 10000000,
      taxAmount: 0,
      sourceType: 'MANUAL',
      fileUrl: null,
      status: InvoiceStatus.ISSUED,
      createdAt: now,
    });
    await dataSource.getRepository(ReceivableOrmEntity).save({
      id: receivableId,
      organizationId,
      customerId,
      invoiceId,
      originalAmount: 10000000,
      paidAmount: 3000000,
      dueDate: new Date('2026-12-20T00:00:00Z'),
      status: ReceivableStatus.OPEN,
      salesRepresentativeId: null,
      createdAt: now,
      closedAt: null,
    });
    return { receivableId, invoiceId };
  }

  it('lists drafts with derived status and supports the status filter', async () => {
    const orphanId = randomUUID();
    const cancelledId = randomUUID();
    await seedDraft(orphanId, new Date('2026-08-14T09:00:00Z'));
    await seedDraft(cancelledId, new Date('2026-08-14T08:00:00Z'));
    await seedAction(
      cancelledId,
      'CANCELLED',
      new Date('2026-08-14T08:01:00Z'),
    );

    const listResponse = await request(app?.getHttpServer())
      .get('/api/v1/copilot/drafts')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const byId = new Map(
      (listResponse.body.items as Array<{ id: string; status: string }>).map(
        (item) => [item.id, item.status],
      ),
    );
    expect(byId.get(orphanId)).toBe('DRAFTED');
    expect(byId.get(cancelledId)).toBe('CANCELLED');

    const filteredResponse = await request(app?.getHttpServer())
      .get('/api/v1/copilot/drafts')
      .query({ status: 'CANCELLED' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(
      (filteredResponse.body.items as Array<{ id: string }>).every(
        (item) => item.id !== orphanId,
      ),
    ).toBe(true);
  });

  it('reopens a CANCELLED draft into a new PENDING action, and blocks a PENDING one', async () => {
    const cancelledDraftId = randomUUID();
    await seedDraft(cancelledDraftId, new Date('2026-08-14T07:00:00Z'));
    await seedAction(
      cancelledDraftId,
      'CANCELLED',
      new Date('2026-08-14T07:01:00Z'),
    );

    const reopenResponse = await request(app?.getHttpServer())
      .post(`/api/v1/copilot/drafts/${cancelledDraftId}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .expect(201);

    expect(reopenResponse.body.pendingAction.status).toBe('PENDING');
    expect(reopenResponse.body.conversationId).toBeTruthy();

    const pendingDraftId = randomUUID();
    await seedDraft(pendingDraftId, new Date('2026-08-14T06:00:00Z'));
    await seedAction(pendingDraftId, 'PENDING', new Date());

    await request(app?.getHttpServer())
      .post(`/api/v1/copilot/drafts/${pendingDraftId}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .expect(409);
  });

  it('edits a DRAFTED draft, and allows editing a PENDING one so it can be revised before confirmation (#548)', async () => {
    const draftId = randomUUID();
    await seedDraft(draftId, new Date('2026-08-14T05:00:00Z'));

    const updateResponse = await request(app?.getHttpServer())
      .patch(`/api/v1/copilot/drafts/${draftId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ subject: 'Tiêu đề đã sửa' })
      .expect(200);

    expect(updateResponse.body.subject).toBe('Tiêu đề đã sửa');
    expect(updateResponse.body.bodyHtml).toBe('<p>body</p>');

    const pendingDraftId = randomUUID();
    await seedDraft(pendingDraftId, new Date('2026-08-14T04:00:00Z'));
    await seedAction(pendingDraftId, 'PENDING', new Date());

    const pendingUpdate = await request(app?.getHttpServer())
      .patch(`/api/v1/copilot/drafts/${pendingDraftId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ subject: 'x' })
      .expect(200);

    expect(pendingUpdate.body.subject).toBe('x');
    expect(pendingUpdate.body.status).toBe('PENDING');
  });

  it('sanitizes bodyHtml on a manual edit', async () => {
    const draftId = randomUUID();
    await seedDraft(draftId, new Date('2026-08-14T02:00:00Z'));

    const updateResponse = await request(app?.getHttpServer())
      .patch(`/api/v1/copilot/drafts/${draftId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ bodyHtml: '<p>Hello</p><script>alert(1)</script>' })
      .expect(200);

    expect(updateResponse.body.bodyHtml).not.toContain('<script');
    expect(updateResponse.body.bodyHtml).toContain('<p>Hello</p>');
  });

  it('regenerates a proposal without persisting it, and blocks a PENDING draft (#544)', async () => {
    const { receivableId } = await seedReceivableGraph();
    const draftId = randomUUID();
    await dataSource.getRepository(CopilotDraftOrmEntity).save({
      id: draftId,
      organizationId,
      userId,
      receivableId,
      recipientEmail: 'alpha@example.com',
      subject: 'Bản nháp gốc',
      bodyHtml: '<p>body</p>',
      tone: null,
      language: null,
      createdAt: new Date('2026-08-14T01:00:00Z'),
    });

    const response = await request(app?.getHttpServer())
      .post(`/api/v1/copilot/drafts/${draftId}/regenerate`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ tone: 'FIRM', language: 'EN' })
      .expect(200);

    expect(response.body).toMatchObject({
      subject: 'Payment reminder HD-9',
      tone: 'FIRM',
      language: 'EN',
    });

    const stored = await dataSource
      .getRepository(CopilotDraftOrmEntity)
      .findOne({ where: { id: draftId } });
    expect(stored?.subject).toBe('Bản nháp gốc');
    expect(stored?.tone).toBeNull();

    const pendingDraftId = randomUUID();
    await seedDraft(pendingDraftId, new Date('2026-08-14T00:30:00Z'));
    await seedAction(pendingDraftId, 'PENDING', new Date());

    await request(app?.getHttpServer())
      .post(`/api/v1/copilot/drafts/${pendingDraftId}/regenerate`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ tone: 'FIRM' })
      .expect(409);
  });

  it('rejects an unknown tone on regenerate with 400 (#544)', async () => {
    const draftId = randomUUID();
    await seedDraft(draftId, new Date('2026-08-14T00:15:00Z'));

    await request(app?.getHttpServer())
      .post(`/api/v1/copilot/drafts/${draftId}/regenerate`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .send({ tone: 'RUDE' })
      .expect(400);
  });

  it('deletes a CANCELLED draft, and blocks deleting a CONFIRMED one', async () => {
    const cancelledDraftId = randomUUID();
    await seedDraft(cancelledDraftId, new Date('2026-08-14T03:00:00Z'));
    await seedAction(
      cancelledDraftId,
      'CANCELLED',
      new Date('2026-08-14T03:01:00Z'),
    );

    await request(app?.getHttpServer())
      .delete(`/api/v1/copilot/drafts/${cancelledDraftId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .expect(200);

    const remaining = await dataSource
      .getRepository(CopilotDraftOrmEntity)
      .findOne({ where: { id: cancelledDraftId } });
    expect(remaining).toBeNull();

    const confirmedDraftId = randomUUID();
    await seedDraft(confirmedDraftId, new Date('2026-08-14T02:00:00Z'));
    await seedAction(
      confirmedDraftId,
      'CONFIRMED',
      new Date('2026-08-14T02:01:00Z'),
    );

    await request(app?.getHttpServer())
      .delete(`/api/v1/copilot/drafts/${confirmedDraftId}`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', randomUUID())
      .expect(409);
  });

  it('searches drafts by subject, customer name and invoice number, combined with status and pagination', async () => {
    const { receivableId } = await seedReceivableGraph('HD-SEARCH-545');
    const otherReceivableId = randomUUID();
    const otherCustomerId = randomUUID();
    const now = new Date();
    await dataSource.getRepository(CustomerOrmEntity).save({
      id: otherCustomerId,
      organizationId,
      name: 'Công ty Beta',
      taxCode: `TAX-${otherCustomerId.slice(0, 8)}`,
      email: 'beta@example.com',
      phone: '0900000001',
      defaultPaymentTermDays: 30,
      creditLimit: 0,
      priority: 0,
      createdAt: now,
    });
    await dataSource.getRepository(ReceivableOrmEntity).save({
      id: otherReceivableId,
      organizationId,
      customerId: otherCustomerId,
      invoiceId: null,
      originalAmount: 5000000,
      paidAmount: 0,
      dueDate: new Date('2026-12-25T00:00:00Z'),
      status: ReceivableStatus.OPEN,
      salesRepresentativeId: null,
      createdAt: now,
      closedAt: null,
    });

    const alphaDraftId = randomUUID();
    const betaDraftId = randomUUID();
    const unrelatedDraftId = randomUUID();
    await seedDraftForReceivable(
      alphaDraftId,
      receivableId,
      'Nhắc thanh toán',
      new Date('2026-08-14T10:00:00Z'),
    );
    await seedDraftForReceivable(
      betaDraftId,
      otherReceivableId,
      'Thông báo công nợ',
      new Date('2026-08-14T09:00:00Z'),
    );
    await seedDraftForReceivable(
      unrelatedDraftId,
      otherReceivableId,
      'Chúc mừng năm mới',
      new Date('2026-08-14T08:00:00Z'),
    );
    await seedAction(alphaDraftId, 'CANCELLED', new Date());

    const search = (term: string, extra: Record<string, string> = {}) =>
      request(app?.getHttpServer())
        .get('/api/v1/copilot/drafts')
        .query({ search: term, ...extra })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

    const byCustomerName = await search('alpha');
    const alphaIds = byCustomerName.body.items.map(
      (item: { id: string }) => item.id,
    );
    expect(alphaIds).toContain(alphaDraftId);
    expect(alphaIds).not.toContain(unrelatedDraftId);

    // Matches the invoice number only: neither the subject nor the customer
    // name contains this token.
    const byInvoiceNumber = await search('search-545');
    expect(
      byInvoiceNumber.body.items.map((item: { id: string }) => item.id),
    ).toEqual([alphaDraftId]);

    const bySubject = await search('năm mới');
    expect(bySubject.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([unrelatedDraftId]),
    );

    // Search combines with the status filter instead of replacing it.
    const cancelled = await search('nhắc', { status: 'CANCELLED' });
    expect(cancelled.body.items.map((item: { id: string }) => item.id)).toEqual(
      [alphaDraftId],
    );
    const drafted = await search('nhắc', { status: 'DRAFTED' });
    expect(drafted.body.items.map((item: { id: string }) => item.id)).toEqual(
      [],
    );

    // Pagination applies to the searched result, not the whole list.
    const firstPage = await search('draft', { limit: '2', page: '1' });
    expect(firstPage.body.total).toBeGreaterThanOrEqual(3);
    expect(firstPage.body.items).toHaveLength(2);
    const secondPage = await search('draft', { limit: '2', page: '2' });
    expect(
      secondPage.body.items.map((item: { id: string }) => item.id),
    ).not.toContain(firstPage.body.items[0].id);

    // Another user's draft never leaks into the search.
    const foreignDraftId = randomUUID();
    await seedDraftForReceivable(
      foreignDraftId,
      receivableId,
      'Nhắc thanh toán của người khác',
      new Date('2026-08-14T07:00:00Z'),
      randomUUID(),
    );
    const afterForeignSeed = await search('alpha');
    expect(
      afterForeignSeed.body.items.map((item: { id: string }) => item.id),
    ).not.toContain(foreignDraftId);

    // The same user in another organization is still a different tenant.
    const foreignOrgDraftId = randomUUID();
    await dataSource.getRepository(CopilotDraftOrmEntity).save({
      id: foreignOrgDraftId,
      organizationId: randomUUID(),
      userId,
      receivableId,
      recipientEmail: 'ap@abc.vn',
      subject: 'Nhắc thanh toán Alpha ở tổ chức khác',
      bodyHtml: '<p>body</p>',
      createdAt: new Date('2026-08-14T06:00:00Z'),
    });
    const afterForeignOrgSeed = await search('alpha');
    expect(
      afterForeignOrgSeed.body.items.map((item: { id: string }) => item.id),
    ).not.toContain(foreignOrgDraftId);
  });

  it('searches conversations by title without leaking another user or organization', async () => {
    const conversationRepo = dataSource.getRepository(
      CopilotConversationOrmEntity,
    );
    const ownId = randomUUID();
    const otherUserId = randomUUID();
    const foreignUserId = randomUUID();
    await conversationRepo.save([
      {
        id: ownId,
        organizationId,
        userId,
        customerId: null,
        title: 'Hỏi về công nợ Alpha',
        createdAt: new Date('2026-08-14T10:00:00Z'),
      },
      {
        id: randomUUID(),
        organizationId,
        userId,
        customerId: null,
        title: 'Soạn email nhắc thanh toán',
        createdAt: new Date('2026-08-14T09:00:00Z'),
      },
      {
        id: randomUUID(),
        organizationId,
        userId: otherUserId,
        customerId: null,
        title: 'Công nợ của người khác',
        createdAt: new Date('2026-08-14T08:00:00Z'),
      },
    ]);

    const response = await request(app?.getHttpServer())
      .get('/api/v1/copilot/conversations')
      .query({ search: 'alpha' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([
      ownId,
    ]);
    expect(response.body.total).toBe(1);

    // The other user's conversation is invisible even without a search term.
    const all = await request(app?.getHttpServer())
      .get('/api/v1/copilot/conversations')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    // 3 = two of the user's own conversations + the one earlier test created
    // through reopen; the other user's row stays out of every page.
    expect(all.body.total).toBe(3);
    expect(
      all.body.items.map((item: { title: string }) => item.title),
    ).not.toContain('Công nợ của người khác');

    // A foreign organization's conversation is invisible too.
    await conversationRepo.save({
      id: randomUUID(),
      organizationId: randomUUID(),
      userId: foreignUserId,
      customerId: null,
      title: 'Alpha ở tổ chức khác',
      createdAt: new Date('2026-08-14T07:00:00Z'),
    });
    const afterForeignOrg = await request(app?.getHttpServer())
      .get('/api/v1/copilot/conversations')
      .query({ search: 'alpha' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      afterForeignOrg.body.items.map((item: { id: string }) => item.id),
    ).toEqual([ownId]);
  });
});
