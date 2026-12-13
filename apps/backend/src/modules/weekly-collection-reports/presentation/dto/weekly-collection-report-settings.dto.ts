import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateWeeklyCollectionReportSettingsDto {
  @ApiProperty({ description: 'Bật hoặc tắt báo cáo hàng tuần.' })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({ description: 'Tạo thông báo trong ứng dụng.' })
  @IsBoolean()
  inAppEnabled: boolean;

  @ApiProperty({ description: 'Gửi bản tổng hợp qua email SMTP.' })
  @IsBoolean()
  emailEnabled: boolean;
}

export class WeeklyCollectionReportSettingsResponseDto {
  @ApiProperty()
  enabled: boolean;

  @ApiProperty()
  inAppEnabled: boolean;

  @ApiProperty()
  emailEnabled: boolean;
}
