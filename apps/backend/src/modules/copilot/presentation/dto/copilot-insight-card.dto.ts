import { ApiProperty } from '@nestjs/swagger';

export class CopilotInsightPromptDto {
  @ApiProperty({
    enum: ['PAYMENT_HISTORY', 'DRAFT_REMINDER', 'CONTINUE', 'EXPLAIN'],
  })
  intent: 'PAYMENT_HISTORY' | 'DRAFT_REMINDER' | 'CONTINUE' | 'EXPLAIN';
  label: string;
  prompt: string;
}

export class CopilotOverdueInsightItemDto {
  customerName: string;
  @ApiProperty({ type: String, nullable: true })
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  overdueDays: number;
  @ApiProperty({ type: [CopilotInsightPromptDto] })
  prompts: CopilotInsightPromptDto[];
}

export class CopilotOverdueInsightCardDto {
  @ApiProperty({ enum: ['OVERDUE'] })
  kind: 'OVERDUE';
  title: string;
  @ApiProperty({ type: [CopilotOverdueInsightItemDto] })
  items: CopilotOverdueInsightItemDto[];
  @ApiProperty({ type: CopilotInsightPromptDto, nullable: true })
  continuationPrompt: CopilotInsightPromptDto | null;
}

export class CopilotRiskInsightItemDto {
  customerName: string;
  @ApiProperty({ type: String, nullable: true })
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  @ApiProperty({ type: [CopilotInsightPromptDto] })
  prompts: CopilotInsightPromptDto[];
  riskScore: number;
  @ApiProperty({ enum: ['HIGH', 'MEDIUM', 'LOW'] })
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW';
  @ApiProperty({ type: [String] })
  reasons: string[];
}

export class CopilotRiskInsightCardDto {
  @ApiProperty({ enum: ['RISK'] })
  kind: 'RISK';
  title: string;
  @ApiProperty({ type: [CopilotRiskInsightItemDto] })
  items: CopilotRiskInsightItemDto[];
}

export class CopilotUnusualInsightItemDto {
  @ApiProperty({ enum: ['SHORTFALL', 'NEAR_DUPLICATE', 'HISTORICAL_LATE'] })
  kind: 'SHORTFALL' | 'NEAR_DUPLICATE' | 'HISTORICAL_LATE';
  @ApiProperty({ type: String, nullable: true })
  customerName: string | null;
  @ApiProperty({ type: String, nullable: true })
  invoiceNumber: string | null;
  description: string;
  @ApiProperty({ type: [CopilotInsightPromptDto] })
  prompts: CopilotInsightPromptDto[];
}

export class CopilotUnusualInsightCardDto {
  @ApiProperty({ enum: ['UNUSUAL_PAYMENT'] })
  kind: 'UNUSUAL_PAYMENT';
  title: string;
  @ApiProperty({ type: [CopilotUnusualInsightItemDto] })
  items: CopilotUnusualInsightItemDto[];
  @ApiProperty({ type: [String] })
  warnings: string[];
}

export type CopilotInsightCardDto =
  | CopilotOverdueInsightCardDto
  | CopilotRiskInsightCardDto
  | CopilotUnusualInsightCardDto;
