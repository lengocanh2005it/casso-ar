import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { COPILOT_MEMORY_REPOSITORY } from './application/copilot-memory-repository.port';
import { CopilotMemoryOrmEntity } from './infrastructure/copilot-memory.orm-entity';
import { TypeOrmCopilotMemoryRepository } from './infrastructure/typeorm-copilot-memory.repository';

// Tách khỏi CopilotModule để xoá thành viên (AuthModule) và tác vụ dọn dữ liệu
// dùng được kho ghi nhớ mà không kéo theo cả Copilot.
@Module({
  imports: [TypeOrmModule.forFeature([CopilotMemoryOrmEntity])],
  providers: [
    {
      provide: COPILOT_MEMORY_REPOSITORY,
      useClass: TypeOrmCopilotMemoryRepository,
    },
  ],
  exports: [COPILOT_MEMORY_REPOSITORY],
})
export class CopilotMemoryModule {}
