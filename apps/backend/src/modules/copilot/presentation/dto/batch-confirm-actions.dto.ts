import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

export const BATCH_CONFIRM_MAX_ITEMS = 10;

export class BatchConfirmActionsDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Pending action ids to confirm, at most 10 per batch',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BATCH_CONFIRM_MAX_ITEMS)
  @IsUUID('4', { each: true })
  actionIds: string[];
}

export class BatchConfirmItemResultDto {
  @ApiProperty()
  actionId: string;

  @ApiProperty({ enum: ['CONFIRMED', 'FAILED'] })
  status: 'CONFIRMED' | 'FAILED';

  @ApiProperty({ type: String, nullable: true })
  reminderExecutionId: string | null;

  @ApiProperty({ type: String, nullable: true })
  errorCode: string | null;

  @ApiProperty({ type: String, nullable: true })
  message: string | null;
}

export class BatchConfirmPendingActionsResponseDto {
  @ApiProperty({ type: [BatchConfirmItemResultDto] })
  results: BatchConfirmItemResultDto[];

  @ApiProperty()
  succeeded: number;

  @ApiProperty()
  failed: number;
}
