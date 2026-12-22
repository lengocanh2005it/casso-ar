import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  ORGANIZATION_DEFAULT_FIELDS,
  type OrganizationDefaultField,
} from '../../application/copilot-memory-context';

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

  @ApiPropertyOptional({
    description:
      'Which of tone/language only carry the organization default rather than a choice the user made for this turn. Omit to treat both as user choices.',
    enum: ORGANIZATION_DEFAULT_FIELDS,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ORGANIZATION_DEFAULT_FIELDS, { each: true })
  organizationDefaultFields?: OrganizationDefaultField[];
}
