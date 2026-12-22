import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { COPILOT_TURN_REPOSITORY } from './application/copilot-turn-repository.port';
import { CopilotTurnOrmEntity } from './infrastructure/copilot-turn.orm-entity';
import { TypeOrmCopilotTurnRepository } from './infrastructure/typeorm-copilot-turn.repository';

// Tách khỏi CopilotModule để RetentionModule dùng được kho turn mà không kéo theo cả Copilot.
@Module({
  imports: [TypeOrmModule.forFeature([CopilotTurnOrmEntity])],
  providers: [
    {
      provide: COPILOT_TURN_REPOSITORY,
      useClass: TypeOrmCopilotTurnRepository,
    },
  ],
  exports: [COPILOT_TURN_REPOSITORY],
})
export class CopilotTurnModule {}
