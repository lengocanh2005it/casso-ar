import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

export class UpdateCopilotSettingsDto {
  @ApiPropertyOptional({
    enum: Object.values(DraftTone),
    required: false,
    nullable: true,
    description: 'Giọng điệu nháp mặc định của tổ chức; null để bỏ mặc định.',
  })
  @IsOptional()
  @IsEnum(DraftTone)
  defaultTone?: DraftTone | null;

  @ApiPropertyOptional({
    enum: Object.values(DraftLanguage),
    required: false,
    nullable: true,
    description: 'Ngôn ngữ nháp mặc định của tổ chức; null để bỏ mặc định.',
  })
  @IsOptional()
  @IsEnum(DraftLanguage)
  defaultLanguage?: DraftLanguage | null;
}

export class CopilotSettingsResponseDto {
  @ApiProperty({ enum: DraftTone, nullable: true })
  defaultTone: DraftTone | null;

  @ApiProperty({ enum: DraftLanguage, nullable: true })
  defaultLanguage: DraftLanguage | null;
}
