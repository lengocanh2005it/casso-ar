import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyModule } from '../../common/idempotency/idempotency.module';
import { AlertsModule } from '../alerts/alerts.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { SmtpConfigModule } from '../smtp-config/smtp-config.module';
import { GenerateWeeklyCollectionReportUseCase } from './application/generate-weekly-collection-report.usecase';
import { GetWeeklyCollectionReportUseCase } from './application/get-weekly-collection-report.usecase';
import { GetWeeklyCollectionReportSettingsUseCase } from './application/get-weekly-collection-report-settings.usecase';
import { UpdateWeeklyCollectionReportSettingsUseCase } from './application/update-weekly-collection-report-settings.usecase';
import { WEEKLY_COLLECTION_REPORT_REPOSITORY } from './application/weekly-collection-report-repository.port';
import { TypeOrmWeeklyCollectionReportRepository } from './infrastructure/typeorm-weekly-collection-report.repository';
import { WeeklyCollectionReportOrmEntity } from './infrastructure/weekly-collection-report.orm-entity';
import { WeeklyCollectionReportScheduler } from './infrastructure/weekly-collection-report-scheduler';
import { WeeklyCollectionReportSettingsOrmEntity } from './infrastructure/weekly-collection-report-settings.orm-entity';
import { WeeklyCollectionReportsController } from './presentation/weekly-collection-reports.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      WeeklyCollectionReportOrmEntity,
      WeeklyCollectionReportSettingsOrmEntity,
    ]),
    IdempotencyModule,
    AlertsModule,
    NotificationsModule,
    OrganizationsModule,
    SmtpConfigModule,
  ],
  controllers: [WeeklyCollectionReportsController],
  providers: [
    {
      provide: WEEKLY_COLLECTION_REPORT_REPOSITORY,
      useClass: TypeOrmWeeklyCollectionReportRepository,
    },
    GetWeeklyCollectionReportSettingsUseCase,
    UpdateWeeklyCollectionReportSettingsUseCase,
    GetWeeklyCollectionReportUseCase,
    GenerateWeeklyCollectionReportUseCase,
    WeeklyCollectionReportScheduler,
  ],
})
export class WeeklyCollectionReportsModule {}
