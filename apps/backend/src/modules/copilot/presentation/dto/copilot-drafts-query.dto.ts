import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import type { CopilotDraftStatus } from '../../application/derive-draft-status';
import { SearchPaginationDto } from './search-pagination.dto';

const COPILOT_DRAFT_STATUSES: CopilotDraftStatus[] = [
  'DRAFTED',
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
  'EXPIRED',
];

export class CopilotDraftsQueryDto extends SearchPaginationDto {
  @ApiProperty({ enum: COPILOT_DRAFT_STATUSES, required: false })
  @IsOptional()
  @IsIn(COPILOT_DRAFT_STATUSES)
  status?: CopilotDraftStatus;
}
