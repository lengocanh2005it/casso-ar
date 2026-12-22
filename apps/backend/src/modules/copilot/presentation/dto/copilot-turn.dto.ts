import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import type { CopilotTurnViewStatus } from '../../domain/copilot-turn';

const TURN_VIEW_STATUSES: CopilotTurnViewStatus[] = [
  'RUNNING',
  'CRASHED',
  'FAILED',
  'EXPIRED',
  'COMPLETED',
  'STOPPED',
  'CANCELLED',
];

export class CopilotTurnStateDto {
  @ApiProperty({ description: 'The idempotency key of the streaming turn' })
  turnKey: string;

  @ApiProperty({ enum: TURN_VIEW_STATUSES })
  status: CopilotTurnViewStatus;

  @ApiProperty({ type: String, nullable: true })
  errorCode: string | null;

  @ApiProperty({
    description: 'Whether the client may resume with manual=false.',
  })
  canAutoResume: boolean;
}

export class ResumeCopilotTurnDto {
  @ApiProperty({
    description:
      'False for an automatic resume (limited per turn), true when the user asked.',
  })
  @IsBoolean()
  manual: boolean;
}
