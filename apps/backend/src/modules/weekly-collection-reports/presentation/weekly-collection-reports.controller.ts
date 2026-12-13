import { Permission } from '@casso-ar/shared-types';
import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { ErrorCode } from '../../../common/errors/error-code';
import { PermissionGuard } from '../../../common/rbac/permission.guard';
import { RequirePermission } from '../../../common/rbac/require-permission.decorator';
import { ApiErrorResponse } from '../../../common/swagger/api-error-response.decorator';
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
  @ApiOkResponse({ type: WeeklyCollectionReportSettingsResponseDto })
  @ApiErrorResponse(
    ErrorCode.VALIDATION_ERROR,
    ErrorCode.UNAUTHORIZED,
    ErrorCode.FORBIDDEN,
  )
  @RequirePermission(Permission.COLLECTION_REPORT_MANAGE)
  async updateSettings(
    @Body() dto: UpdateWeeklyCollectionReportSettingsDto,
  ): Promise<WeeklyCollectionReportSettingsResponseDto> {
    const settings = await this.updateSettingsUseCase.execute(dto);
    return {
      enabled: settings.enabled,
      inAppEnabled: settings.inAppEnabled,
      emailEnabled: settings.emailEnabled,
    };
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
