export interface TopOverdueReportItem {
  receivableId: string;
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: string;
  dueDate: string;
}

export interface WeeklyCollectionReportProps {
  id: string;
  organizationId: string;
  weekStart: string;
  weekEnd: string;
  periodFrom: Date;
  periodToExclusive: Date;
  copilotTurnCount: number;
  draftsCreated: number;
  draftsSent: number;
  collectedAmount: string;
  outstandingAmount: string;
  topOverdue: TopOverdueReportItem[];
  exceptionQueueCount: number;
  createdAt: Date;
}

export class WeeklyCollectionReport {
  readonly id: string;
  readonly organizationId: string;
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly periodFrom: Date;
  readonly periodToExclusive: Date;
  readonly copilotTurnCount: number;
  readonly draftsCreated: number;
  readonly draftsSent: number;
  readonly collectedAmount: string;
  readonly outstandingAmount: string;
  readonly topOverdue: TopOverdueReportItem[];
  readonly exceptionQueueCount: number;
  readonly createdAt: Date;

  constructor(props: WeeklyCollectionReportProps) {
    this.id = props.id;
    this.organizationId = props.organizationId;
    this.weekStart = props.weekStart;
    this.weekEnd = props.weekEnd;
    this.periodFrom = props.periodFrom;
    this.periodToExclusive = props.periodToExclusive;
    this.copilotTurnCount = props.copilotTurnCount;
    this.draftsCreated = props.draftsCreated;
    this.draftsSent = props.draftsSent;
    this.collectedAmount = props.collectedAmount;
    this.outstandingAmount = props.outstandingAmount;
    this.topOverdue = props.topOverdue;
    this.exceptionQueueCount = props.exceptionQueueCount;
    this.createdAt = props.createdAt;
  }
}
