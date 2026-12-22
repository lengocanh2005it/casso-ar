import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsOptional,
  IsUUID,
} from 'class-validator';
import type { CopilotGuidedEventStep } from '../../application/conversation-repository.port';
import {
  ORGANIZATION_DEFAULT_FIELDS,
  type OrganizationDefaultField,
} from '../../application/copilot-memory-context';
export class GuidedReminderCustomerDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() email: string;
  @ApiProperty() eligibleReceivableCount: number;
}
export class GuidedReminderReceivableDto {
  @ApiProperty() id: string;
  @ApiProperty() customerId: string;
  @ApiProperty({ nullable: true }) invoiceNumber: string | null;
  @ApiProperty() remainingAmount: number;
  @ApiProperty() dueDate: string;
  @ApiProperty() status: string;
  @ApiProperty() isDisputed: boolean;
}
export class GuidedReminderPageDto {
  @ApiProperty({ type: [GuidedReminderCustomerDto] })
  items: GuidedReminderCustomerDto[];
  @ApiProperty() total: number;
  @ApiProperty() page: number;
  @ApiProperty() limit: number;
}

export class RecordGuidedEventDto {
  @IsUUID() flowId!: string;
  @IsIn([
    'STARTED',
    'CUSTOMER_SELECTED',
    'RECEIVABLE_SELECTED',
    'OPTIONS_SELECTED',
    'EXITED',
    'CANCELLED',
  ])
  step!: CopilotGuidedEventStep;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() receivableId?: string;
  @IsOptional() @IsEnum(DraftTone) tone?: DraftTone | null;
  @IsOptional() @IsEnum(DraftLanguage) language?: DraftLanguage | null;
}

export class CreateGuidedDraftDto {
  @IsUUID() flowId!: string;
  @IsUUID() customerId!: string;
  @IsUUID() receivableId!: string;
  @IsOptional() @IsEnum(DraftTone) tone?: DraftTone | null;
  @IsOptional() @IsEnum(DraftLanguage) language?: DraftLanguage | null;
  @ApiPropertyOptional({
    description:
      'Which of tone/language only carry the organization default rather than a user choice.',
    enum: ORGANIZATION_DEFAULT_FIELDS,
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(ORGANIZATION_DEFAULT_FIELDS, { each: true })
  organizationDefaultFields?: OrganizationDefaultField[];
}
