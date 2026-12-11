import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

export class RegenerateCopilotDraftDto {
  @ApiPropertyOptional({
    enum: Object.values(DraftTone),
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsEnum(DraftTone)
  tone?: DraftTone | null;

  @ApiPropertyOptional({
    enum: Object.values(DraftLanguage),
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsEnum(DraftLanguage)
  language?: DraftLanguage | null;
}
