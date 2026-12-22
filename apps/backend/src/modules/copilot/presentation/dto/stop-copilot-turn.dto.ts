import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class StopCopilotTurnDto {
  @ApiProperty({ description: 'The idempotency key of the streaming turn' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  turnKey: string;
}

export class StopCopilotTurnResponseDto {
  @ApiProperty({ description: 'Whether a running turn was found and stopped' })
  stopped: boolean;
}
