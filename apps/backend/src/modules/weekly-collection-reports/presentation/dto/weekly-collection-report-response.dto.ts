import { ApiProperty } from '@nestjs/swagger';
import type {
  TopOverdueReportItem,
  WeeklyCollectionReport,
} from '../../domain/weekly-collection-report';

export class WeeklyCollectionReportOverdueDto implements TopOverdueReportItem {
  @ApiProperty()
  receivableId: string;

  @ApiProperty()
  customerName: string;

  @ApiProperty({ nullable: true })
  invoiceNumber: string | null;

  @ApiProperty({ type: String, example: '5000000' })
  remainingAmount: string;

  @ApiProperty()
  dueDate: string;
}

export class WeeklyCollectionReportResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  weekStart: string;

  @ApiProperty()
  weekEnd: string;

  @ApiProperty()
  periodFrom: string;

  @ApiProperty()
  periodToExclusive: string;

  @ApiProperty()
  copilotTurnCount: number;

  @ApiProperty()
  draftsCreated: number;

  @ApiProperty()
  draftsSent: number;

  @ApiProperty({ type: String, example: '9000000' })
  collectedAmount: string;

  @ApiProperty({ type: String, example: '7000000' })
  outstandingAmount: string;

  @ApiProperty({ type: [WeeklyCollectionReportOverdueDto] })
  topOverdue: WeeklyCollectionReportOverdueDto[];

  @ApiProperty()
  exceptionQueueCount: number;

  @ApiProperty()
  createdAt: string;
}

export function toWeeklyCollectionReportResponse(
  report: WeeklyCollectionReport,
): WeeklyCollectionReportResponseDto {
  return {
    id: report.id,
    weekStart: report.weekStart,
    weekEnd: report.weekEnd,
    periodFrom: report.periodFrom.toISOString(),
    periodToExclusive: report.periodToExclusive.toISOString(),
    copilotTurnCount: report.copilotTurnCount,
    draftsCreated: report.draftsCreated,
    draftsSent: report.draftsSent,
    collectedAmount: report.collectedAmount,
    outstandingAmount: report.outstandingAmount,
    topOverdue: report.topOverdue,
    exceptionQueueCount: report.exceptionQueueCount,
    createdAt: report.createdAt.toISOString(),
  };
}
