import { Permission } from '@casso-ar/shared-types';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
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
import { GetWeeklyCollectionReportUseCase } from '../application/get-weekly-collection-report.usecase';
import { GetWeeklyCollectionReportSettingsUseCase } from '../application/get-weekly-collection-report-settings.usecase';
import { UpdateWeeklyCollectionReportSettingsUseCase } from '../application/update-weekly-collection-report-settings.usecase';
import {
  toWeeklyCollectionReportResponse,
  WeeklyCollectionReportResponseDto,
} from './dto/weekly-collection-report-response.dto';
import {
  UpdateWeeklyCollectionReportSettingsDto,
  WeeklyCollectionReportSettingsResponseDto,
} from './dto/weekly-collection-report-settings.dto';

@ApiTags('weekly-collection-reports')
@Controller('weekly-collection-reports')
@UseGuards(JwtAuthGuard, PermissionGuard)
export class WeeklyCollectionReportsController {
  constructor(
    private readonly getSettingsUseCase: GetWeeklyCollectionReportSettingsUseCase,
    private readonly updateSettingsUseCase: UpdateWeeklyCollectionReportSettingsUseCase,
    private readonly getReportUseCase: GetWeeklyCollectionReportUseCase,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get weekly collection report settings' })
  @ApiOkResponse({ type: WeeklyCollectionReportSettingsResponseDto })
  @ApiErrorResponse(ErrorCode.UNAUTHORIZED, ErrorCode.FORBIDDEN)
  @RequirePermission(Permission.COLLECTION_REPORT_MANAGE)
  async getSettings(): Promise<WeeklyCollectionReportSettingsResponseDto> {
    const settings = await this.getSettingsUseCase.execute();
    return {
      enabled: settings.enabled,
      inAppEnabled: settings.inAppEnabled,
      emailEnabled: settings.emailEnabled,
    };
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Update weekly collection report settings' })
  @ApiIdempotencyKey()
  @ApiOkResponse({ type: WeeklyCollectionReportSettingsResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.IDEMPOTENCY_KEY_REUSED,
    ErrorCode.OPTIMISTIC_LOCK_CONFLICT,
  )
  @RequirePermission(Permission.COLLECTION_REPORT_MANAGE)
  async updateSettings(
    @Headers('idempotency-key') key: string | undefined,
    @Body() dto: UpdateWeeklyCollectionReportSettingsDto,
  ): Promise<WeeklyCollectionReportSettingsResponseDto> {
    return this.idempotency.execute(
      'PATCH /weekly-collection-reports/settings',
      key,
      dto,
      async () => {
        const settings = await this.updateSettingsUseCase.execute(dto);
        return {
          enabled: settings.enabled,
          inAppEnabled: settings.inAppEnabled,
          emailEnabled: settings.emailEnabled,
        };
      },
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a weekly collection report snapshot' })
  @ApiOkResponse({ type: WeeklyCollectionReportResponseDto })
  @ApiErrorResponse(
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
    ErrorCode.NOT_FOUND,
  )
  @RequirePermission(Permission.REPORT_READ)
  async getReport(
    @Param('id') id: string,
  ): Promise<WeeklyCollectionReportResponseDto> {
    return toWeeklyCollectionReportResponse(
      await this.getReportUseCase.execute(id),
    );
  }
}
