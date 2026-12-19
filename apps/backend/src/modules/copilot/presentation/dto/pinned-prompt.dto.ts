import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_PINNED_PROMPT_LENGTH } from '../../domain/copilot-pinned-prompt';

export class PinCopilotPromptDto {
  @ApiProperty({
    description: 'Câu hỏi mẫu muốn ghim.',
    maxLength: MAX_PINNED_PROMPT_LENGTH,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_PINNED_PROMPT_LENGTH)
  content: string;
}

export class PinnedPromptResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  content: string;

  @ApiProperty()
  createdAt: string;
}

export class PinnedPromptsResponseDto {
  @ApiProperty({ type: PinnedPromptResponseDto, isArray: true })
  items: PinnedPromptResponseDto[];
}
