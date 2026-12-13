// biome-ignore assist/source/organizeImports: BankAccountsModule must evaluate before AuthModule to avoid a runtime module cycle.
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  extractIp,
  extractSignupEmail,
  extractTaxCode,
} from './modules/auth/presentation/auth-rate-limit-trackers';
import { JwtStrategy } from './common/auth/jwt.strategy';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard';
import { AuditModule } from './common/audit/audit.module';
import { IdempotencyModule } from './common/idempotency/idempotency.module';
import { TenancyModule } from './common/tenancy/tenancy.module';
import { CommonTokensModule } from './common/tokens/common-tokens.module';
import { RateLimitingModule } from './common/rate-limiting/rate-limiting.module';
import { RetentionModule } from './common/retention/retention.module';
import { TenantContextInterceptor } from './common/tenancy/tenant-context.interceptor';
import { ObservabilityModule } from './common/observability/observability.module';
import { getBullMqConfig } from './config/bullmq.config';
import { getJwtModuleOptions } from './config/jwt.config';
import { getTypeOrmConfig } from './config/typeorm.config';
import { BankAccountsModule } from './modules/bank-accounts/bank-accounts.module';
import { BankConnectionsModule } from './modules/bank-connections/bank-connections.module';
import { BillingModule } from './modules/billing/billing.module';
import { PayosModule } from './modules/payos/payos.module';
import { CollectionActivityModule } from './modules/collection-activity/collection-activity.module';
import { CopilotModule } from './modules/copilot/copilot.module';
import { CustomersModule } from './modules/customers/customers.module';
import { DisputesModule } from './modules/disputes/disputes.module';
import { AuditLogsModule } from './modules/audit-logs/audit-logs.module';
import { EmailTemplatesModule } from './modules/email-templates/email-templates.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { OrganizationLockGuard } from './modules/organizations/presentation/organization-lock.guard';
import { MembershipBlockGuard } from './modules/organizations/presentation/membership-block.guard';
import { PaymentsModule } from './modules/payments/payments.module';
import { ReceivablesModule } from './modules/receivables/receivables.module';
import { ReceivableBalanceHistoryModule } from './modules/receivable-balance-history/receivable-balance-history.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { RemindersModule } from './modules/reminders/reminders.module';
import { UsersModule } from './modules/users/users.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { AuthModule } from './modules/auth/auth.module';
import { EmailVerifiedGuard } from './modules/auth/presentation/email-verified.guard';
import { ExceptionQueueModule } from './modules/exception-queue/exception-queue.module';
import { InvoiceImportModule } from './modules/invoice-import/invoice-import.module';
import { InternalTasksModule } from './modules/internal-tasks/internal-tasks.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { SmtpConfigModule } from './modules/smtp-config/smtp-config.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { AdminModule } from './modules/admin/admin.module';
import { ProfileModule } from './modules/profile/profile.module';
import { WeeklyCollectionReportsModule } from './modules/weekly-collection-reports/weekly-collection-reports.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        // Route-level `@Throttle({ default: { limit, ttl } })` decorators
        // (bank-connections, copilot, payos, receivable-balance-history
        // export, smtp-config, webhooks) only take effect if a throttler
        // named 'default' is registered here — ThrottlerGuard iterates only
        // the throttlers listed in this array, keyed by name. No getTracker
        // here on purpose: each route's own guard (or the base IP tracker)
        // supplies it via ThrottlerGuard's getTracker/commonOptions fallback.
        name: 'default',
        ttl: 60_000,
        limit: 100,
      },
      {
        name: 'ip',
        ttl: 15 * 60 * 1000,
        limit: 20,
        getTracker: (req: Record<string, unknown>) => extractIp(req),
      },
      {
        name: 'email',
        ttl: 60 * 60 * 1000,
        limit: 5,
        getTracker: (req: Record<string, unknown>) =>
          extractSignupEmail(req) ?? 'no-email',
        skipIf: (context) =>
          extractSignupEmail(context.switchToHttp().getRequest()) === null,
      },
      {
        name: 'taxCode',
        ttl: 60 * 60 * 1000,
        limit: 5,
        getTracker: (req: Record<string, unknown>) =>
          extractTaxCode(req) ?? 'no-tax-code',
        skipIf: (context) =>
          extractTaxCode(context.switchToHttp().getRequest()) === null,
      },
    ]),
    RateLimitingModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: getTypeOrmConfig,
    }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: getBullMqConfig,
    }),
    EventEmitterModule.forRoot(),
    ScheduleModule.forRoot(),
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: getJwtModuleOptions,
    }),
    TenancyModule,
    ObservabilityModule,
    CommonTokensModule,
    IdempotencyModule,
    RetentionModule,
    AuditModule,
    AuditLogsModule,
    ReceivableBalanceHistoryModule,
    LedgerModule,
    OrganizationsModule,
    BillingModule,
    PayosModule,
    BankConnectionsModule,
    BankAccountsModule,
    AuthModule,
    CustomersModule,
    EmailTemplatesModule,
    InvoicesModule,
    ReceivablesModule,
    DisputesModule,
    CollectionActivityModule,
    CopilotModule,
    PaymentsModule,
    UsersModule,
    RemindersModule,
    NotificationsModule,
    WebhooksModule,
    ExceptionQueueModule,
    InvoiceImportModule,
    InternalTasksModule,
    ReportingModule,
    SmtpConfigModule,
    AlertsModule,
    AdminModule,
    ProfileModule,
    WeeklyCollectionReportsModule,
  ],
  providers: [
    JwtStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: EmailVerifiedGuard },
    { provide: APP_GUARD, useClass: OrganizationLockGuard },
    { provide: APP_GUARD, useClass: MembershipBlockGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantContextInterceptor },
  ],
})
export class AppModule {}
