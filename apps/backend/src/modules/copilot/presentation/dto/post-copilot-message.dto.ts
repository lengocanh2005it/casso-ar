import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class PostCopilotMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(10_000)
  content: string;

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
