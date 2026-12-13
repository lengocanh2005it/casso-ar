import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationDto } from '../../../../common/dto/pagination.dto';
import { MAX_SEARCH_LENGTH } from '../../../../common/validation/search-length';
import type { CopilotDraftStatus } from '../../application/derive-draft-status';

const COPILOT_DRAFT_STATUSES: CopilotDraftStatus[] = [
  'DRAFTED',
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
  'EXPIRED',
];

export class CopilotDraftsQueryDto extends PaginationDto {
  @ApiProperty({ enum: COPILOT_DRAFT_STATUSES, required: false })
  @IsOptional()
  @IsIn(COPILOT_DRAFT_STATUSES)
  status?: CopilotDraftStatus;

  @ApiPropertyOptional({ maxLength: MAX_SEARCH_LENGTH })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(MAX_SEARCH_LENGTH)
  search?: string;
}
