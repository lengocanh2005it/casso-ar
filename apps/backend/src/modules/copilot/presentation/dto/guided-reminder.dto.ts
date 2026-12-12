import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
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
  @IsUUID() step!: string;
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
}
