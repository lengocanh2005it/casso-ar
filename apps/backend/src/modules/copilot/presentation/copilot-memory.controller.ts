import { Permission } from '@casso-ar/shared-types';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { ErrorCode } from '../../../common/errors/error-code';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { PermissionGuard } from '../../../common/rbac/permission.guard';
import { RequirePermission } from '../../../common/rbac/require-permission.decorator';
import { ApiErrorResponse } from '../../../common/swagger/api-error-response.decorator';
import { ApiIdempotencyKey } from '../../../common/swagger/api-idempotency-key.decorator';
import { successResponseSchema } from '../../../common/swagger/success-response-schema';
import { DeleteAllCopilotMemoriesUseCase } from '../application/delete-all-copilot-memories.usecase';
import { DeleteCopilotMemoryUseCase } from '../application/delete-copilot-memory.usecase';
import { ListCopilotMemoriesUseCase } from '../application/list-copilot-memories.usecase';
import { UndoCopilotMemoryUseCase } from '../application/undo-copilot-memory.usecase';
import {
  CopilotMemoriesResponseDto,
  toCopilotMemoriesResponseDto,
} from './dto/copilot-memory.dto';

// Mọi người dùng Copilot đều tự quản lý ghi nhớ của mình; phạm vi luôn lấy từ
// phiên đăng nhập nên không có cách xem ghi nhớ của người khác.
@ApiTags('copilot')
@Controller('copilot/memories')
@UseGuards(JwtAuthGuard, PermissionGuard)
export class CopilotMemoryController {
  constructor(
    private readonly listCopilotMemoriesUseCase: ListCopilotMemoriesUseCase,
    private readonly deleteCopilotMemoryUseCase: DeleteCopilotMemoryUseCase,
    private readonly deleteAllCopilotMemoriesUseCase: DeleteAllCopilotMemoriesUseCase,
    private readonly undoCopilotMemoryUseCase: UndoCopilotMemoryUseCase,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List what Copilot remembers for the current user' })
  @ApiOkResponse({ type: CopilotMemoriesResponseDto })
  @ApiErrorResponse(ErrorCode.UNAUTHORIZED, ErrorCode.FORBIDDEN)
  @RequirePermission(Permission.RECEIVABLE_READ)
  async list(): Promise<CopilotMemoriesResponseDto> {
    return toCopilotMemoriesResponseDto(
      await this.listCopilotMemoriesUseCase.execute(),
    );
  }

  @Delete()
  @ApiOperation({ summary: 'Delete every Copilot memory of the current user' })
  @ApiIdempotencyKey()
  @ApiOkResponse({
    schema: { ...successResponseSchema(), required: ['success'] },
  })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async removeAll(
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'DELETE /copilot/memories',
      idempotencyKey,
      {},
      async () => {
        await this.deleteAllCopilotMemoriesUseCase.execute();
        return { success: true };
      },
    );
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete one Copilot memory of the current user' })
  @ApiIdempotencyKey()
  @ApiOkResponse({
    schema: { ...successResponseSchema(), required: ['success'] },
  })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'DELETE /copilot/memories/:id',
      idempotencyKey,
      { id },
      async () => {
        await this.deleteCopilotMemoryUseCase.execute(id);
        return { success: true };
      },
    );
  }

  @Post(':id/undo')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Undo saving a Copilot memory, restoring the entry it replaced if any',
  })
  @ApiIdempotencyKey()
  @ApiOkResponse({
    schema: { ...successResponseSchema(), required: ['success'] },
  })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
  )
  @RequirePermission(Permission.RECEIVABLE_READ)
  async undo(
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.idempotency.execute(
      'POST /copilot/memories/:id/undo',
      idempotencyKey,
      { id },
      async () => {
        await this.undoCopilotMemoryUseCase.execute(id);
        return { success: true };
      },
    );
  }
}
