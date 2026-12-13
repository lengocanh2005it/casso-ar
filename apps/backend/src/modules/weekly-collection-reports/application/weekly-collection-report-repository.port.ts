import type {
  TopOverdueReportItem,
  WeeklyCollectionReport,
} from '../domain/weekly-collection-report';
import type { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import type { WeeklyCollectionPeriod } from './weekly-collection-report-period';

export interface WeeklyCollectionReportMetrics {
  copilotTurnCount: number;
  draftsCreated: number;
  draftsSent: number;
  collectedAmount: string;
  outstandingAmount: string;
  topOverdue: TopOverdueReportItem[];
  exceptionQueueCount: number;
}

export interface WeeklyReportRecipient {
  userId: string;
  email: string;
}

export interface IWeeklyCollectionReportRepository {
  collectMetrics(
    organizationId: string,
    period: WeeklyCollectionPeriod,
    asOf?: Date,
  ): Promise<WeeklyCollectionReportMetrics>;
  findRecipients(organizationId: string): Promise<WeeklyReportRecipient[]>;
  findSettings(
    organizationId: string,
  ): Promise<WeeklyCollectionReportSettings | null>;
  saveSettings(settings: WeeklyCollectionReportSettings): Promise<void>;
  insertIfAbsent(report: WeeklyCollectionReport): Promise<boolean>;
  findByWeekStart(
    organizationId: string,
    weekStart: string,
  ): Promise<WeeklyCollectionReport | null>;
  findById(
    id: string,
    organizationId: string,
  ): Promise<WeeklyCollectionReport | null>;
}

export const WEEKLY_COLLECTION_REPORT_REPOSITORY = Symbol(
  'WEEKLY_COLLECTION_REPORT_REPOSITORY',
);
