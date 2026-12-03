import { ApiProperty } from '@nestjs/swagger';

export class CopilotInsightPromptDto {
  @ApiProperty({ enum: ['PAYMENT_HISTORY', 'DRAFT_REMINDER', 'CONTINUE'] })
  intent: 'PAYMENT_HISTORY' | 'DRAFT_REMINDER' | 'CONTINUE';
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
  recordedAt: string;
  @ApiProperty({ type: [CopilotOverdueInsightItemDto] })
  items: CopilotOverdueInsightItemDto[];
  @ApiProperty({ type: CopilotInsightPromptDto, nullable: true })
  continuationPrompt: CopilotInsightPromptDto | null;
}

export type CopilotInsightCardDto = CopilotOverdueInsightCardDto;
