import { ApiProperty } from '@nestjs/swagger';
import type { CopilotMemoryView } from '../../application/copilot-memory-repository.port';
import { MAX_COPILOT_MEMORIES } from '../../domain/copilot-memory';

export class CopilotMemoryResponseDto {
  id: string;
  content: string;
  /** true khi ghi nhớ chỉ áp dụng cho một khách hàng. */
  appliesToCustomer: boolean;
  /** null khi là ghi nhớ chung hoặc khách hàng không còn trong phạm vi được xem. */
  customerName: string | null;
  createdAt: string;
  expiresAt: string;
}

export class CopilotMemoriesResponseDto {
  @ApiProperty({ type: CopilotMemoryResponseDto, isArray: true })
  items: CopilotMemoryResponseDto[];
  /** Số ghi nhớ tối đa của mỗi người trong một tổ chức. */
  limit: number;
}

export const toCopilotMemoriesResponseDto = (
  memories: CopilotMemoryView[],
): CopilotMemoriesResponseDto => ({
  items: memories.map((memory) => ({
    id: memory.id,
    content: memory.content,
    appliesToCustomer: memory.customerId !== null,
    customerName: memory.customerName,
    createdAt: memory.createdAt.toISOString(),
    expiresAt: memory.expiresAt.toISOString(),
  })),
  limit: MAX_COPILOT_MEMORIES,
});
