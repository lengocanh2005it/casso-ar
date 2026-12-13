import { ApiProperty } from '@nestjs/swagger';
import type { CopilotAttentionCard } from '../../application/get-copilot-attention-cards.usecase';

export class CopilotAttentionCardDto {
  @ApiProperty({ enum: ['EXCEPTION_QUEUE', 'LARGEST_OVERDUE', 'TOP_RISK'] })
  kind: 'EXCEPTION_QUEUE' | 'LARGEST_OVERDUE' | 'TOP_RISK';
  @ApiProperty({ enum: ['ready', 'empty', 'error'] })
  status: 'ready' | 'empty' | 'error';
  prompt: string;
  @ApiProperty({ type: Number, nullable: true })
  count: number | null;
  @ApiProperty({ type: String, nullable: true })
  customerName: string | null;
  @ApiProperty({ type: String, nullable: true })
  invoiceNumber: string | null;
  @ApiProperty({ type: Number, nullable: true })
  remainingAmount: number | null;
  @ApiProperty({ type: String, nullable: true })
  dueDate: string | null;
  @ApiProperty({ type: Number, nullable: true })
  riskScore: number | null;
  @ApiProperty({ enum: ['HIGH', 'MEDIUM', 'LOW'], nullable: true })
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  @ApiProperty({ type: [String] })
  reasons: string[];
}

export function toCopilotAttentionCardDto(
  card: CopilotAttentionCard,
): CopilotAttentionCardDto {
  const dto = new CopilotAttentionCardDto();
  dto.kind = card.kind;
  dto.status = card.status;
  dto.prompt = card.prompt;
  dto.count = card.kind === 'EXCEPTION_QUEUE' ? card.count : null;
  dto.customerName = card.kind === 'EXCEPTION_QUEUE' ? null : card.customerName;
  dto.invoiceNumber =
    card.kind === 'EXCEPTION_QUEUE' ? null : card.invoiceNumber;
  dto.remainingAmount =
    card.kind === 'EXCEPTION_QUEUE' ? null : card.remainingAmount;
  dto.dueDate = card.kind === 'EXCEPTION_QUEUE' ? null : card.dueDate;
  dto.riskScore = card.kind === 'TOP_RISK' ? card.riskScore : null;
  dto.riskBand = card.kind === 'TOP_RISK' ? card.riskBand : null;
  dto.reasons = card.kind === 'TOP_RISK' ? card.reasons : [];
  return dto;
}
