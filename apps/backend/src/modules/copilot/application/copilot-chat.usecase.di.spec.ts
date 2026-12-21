import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { THROTTLER_OPTIONS } from '@nestjs/throttler/dist/throttler.constants';
import { ThrottlerStorage } from '@nestjs/throttler/dist/throttler-storage.interface';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AI_CHAT_PROVIDER } from '../../../common/ai/ai-chat-provider.port';
import { AuditContextService } from '../../../common/audit/audit-context';
import { AUDIT_LOG_REPOSITORY } from '../../../common/audit/audit-log-repository.port';
import { JsonLogger } from '../../../common/observability/json-logger.service';
import { MetricsService } from '../../../common/observability/metrics.service';
import { RequestIdStore } from '../../../common/observability/request-id.store';
import { RATE_LIMIT_REDIS_CLIENT } from '../../../common/rate-limiting/rate-limit-redis-client.provider';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CUSTOMER_REPOSITORY } from '../../customers/application/customer-repository.port';
import { INVOICE_REPOSITORY } from '../../invoices/application/invoice-repository.port';
import { LedgerEventRecorderService } from '../../ledger/application/ledger-event-recorder.service';
import { RECEIVABLE_BALANCE_HISTORY_QUERY } from '../../receivable-balance-history/application/receivable-balance-history-query.port';
import { ReceivableBalanceHistoryRecorderService } from '../../receivable-balance-history/application/receivable-balance-history-recorder.service';
import { RECEIVABLE_REPOSITORY } from '../../receivables/application/receivable-repository.port';
import { CopilotModule } from '../copilot.module';
import { AI_USAGE_LOG_REPOSITORY } from './ai-usage-log-repository.port';
import { COPILOT_CONVERSATION_REPOSITORY } from './conversation-repository.port';
import { CopilotChatUseCase } from './copilot-chat.usecase';
import { COPILOT_SETTINGS_REPOSITORY } from './copilot-settings-repository.port';
import { COPILOT_TOOL_RETRY_DELAY } from './copilot-tool-retry-delay.port';
import { COPILOT_DRAFT_REPOSITORY } from './draft-repository.port';
import { GUIDED_REMINDER_REPOSITORY } from './guided-reminder-repository.port';
import { COPILOT_PENDING_ACTION_REPOSITORY } from './pending-action-repository.port';

// Stands in for the app's global infrastructure (TypeOrmModule.forRoot and
// CommonTokensModule): TypeOrmModule.forFeature resolves the DataSource, and
// IdempotencyModule the tenant context, from globally exported providers.
@Global()
@Module({
  providers: [
    {
      provide: getDataSourceToken(),
      useValue: {
        // TypeOrmModule.forFeature asks the DataSource for a repository at
        // construction (after reading entityMetadatas and options.type), so
        // a stub must answer those instead of crashing.
        entityMetadatas: [],
        options: { type: 'postgres' },
        getRepository: () => ({
          find: async () => [],
          findOne: async () => null,
          save: async (entity: unknown) => entity,
          createQueryBuilder: () => ({}),
        }),
        manager: {},
        transaction: async (cb: (manager: unknown) => Promise<unknown>) =>
          cb({}),
      },
    },
    { provide: TenantContextService, useValue: {} },
    { provide: RECEIVABLE_BALANCE_HISTORY_QUERY, useValue: {} },
    { provide: AuditContextService, useValue: {} },
    { provide: EventEmitter2, useValue: {} },
    { provide: ReceivableBalanceHistoryRecorderService, useValue: {} },
    { provide: AUDIT_LOG_REPOSITORY, useValue: {} },
    { provide: LedgerEventRecorderService, useValue: {} },
    // The real app's ConfigModule is global; adapters read config from it.
    {
      provide: ConfigService,
      useValue: {
        get: (_key: string, fallback?: unknown) => fallback,
        getOrThrow: (key: string) =>
          key === 'ACCESS_TOKEN_ENCRYPTION_KEY' ? 'a'.repeat(64) : 'di-spec',
      },
    },
    { provide: JsonLogger, useValue: {} },
    // RateLimitingModule is global in the real app and opens a real Redis
    // connection at construction.
    { provide: RATE_LIMIT_REDIS_CLIENT, useValue: {} },
    { provide: MetricsService, useValue: {} },
    { provide: RequestIdStore, useValue: {} },
    // ThrottlerModule.forRoot normally provides this.
    { provide: THROTTLER_OPTIONS, useValue: {} },
    { provide: ThrottlerStorage, useValue: {} },
  ],
  exports: [
    getDataSourceToken(),
    TenantContextService,
    RECEIVABLE_BALANCE_HISTORY_QUERY,
    AuditContextService,
    EventEmitter2,
    ReceivableBalanceHistoryRecorderService,
    AUDIT_LOG_REPOSITORY,
    LedgerEventRecorderService,
    ConfigService,
    JsonLogger,
    RATE_LIMIT_REDIS_CLIENT,
    MetricsService,
    RequestIdStore,
    THROTTLER_OPTIONS,
    ThrottlerStorage,
  ],
})
class GlobalInfrastructureStubModule {}

// Compiles the REAL CopilotModule (not a hand-built provider list), so it
// proves the module itself provides every token CopilotChatUseCase needs,
// including the retry delay port. A param typed as a bare function (an
// injected `sleep` with no token) resolves to `Function` and makes Nest 11
// throw, which a plain `new CopilotChatUseCase(...)` unit test never catches.
// External infrastructure (database-backed repositories and adapters) is
// replaced with empty values; everything inside the module stays real.
describe('CopilotModule DI wiring', () => {
  it('compiles the real module and resolves the use case with its retry delay port', async () => {
    // Adapters constructed by the real module tree validate their config at
    // construction, exactly like an app boot; only these are needed here.
    const saved = { ...process.env };
    process.env.RESEND_API_KEY = 'di-spec-key';
    process.env.JWT_SECRET = 'di-spec-secret';
    process.env.ACCESS_TOKEN_ENCRYPTION_KEY = 'a'.repeat(64);
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [GlobalInfrastructureStubModule, CopilotModule],
      })
        .overrideProvider(AI_CHAT_PROVIDER)
        .useValue({})
        .overrideProvider(COPILOT_CONVERSATION_REPOSITORY)
        .useValue({})
        .overrideProvider(COPILOT_PENDING_ACTION_REPOSITORY)
        .useValue({})
        .overrideProvider(COPILOT_DRAFT_REPOSITORY)
        .useValue({})
        .overrideProvider(GUIDED_REMINDER_REPOSITORY)
        .useValue({})
        .overrideProvider(COPILOT_SETTINGS_REPOSITORY)
        .useValue({})
        .overrideProvider(AI_USAGE_LOG_REPOSITORY)
        .useValue({})
        .overrideProvider(RECEIVABLE_REPOSITORY)
        .useValue({})
        .overrideProvider(CUSTOMER_REPOSITORY)
        .useValue({})
        .overrideProvider(INVOICE_REPOSITORY)
        .useValue({})
        .compile();

      expect(moduleRef.get(CopilotChatUseCase)).toBeInstanceOf(
        CopilotChatUseCase,
      );
      expect(moduleRef.get(COPILOT_TOOL_RETRY_DELAY)).toEqual(
        expect.any(Function),
      );
      await moduleRef.close();
    } finally {
      process.env = saved;
    }
  });
});
