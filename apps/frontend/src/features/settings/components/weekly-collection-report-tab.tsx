import { Permission } from '@casso-ar/shared-types';
import { BarChart3 } from 'lucide-react';
import { SectionHeading } from '@/components/layout/section-heading';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { QueryError } from '@/components/ui/query-error';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import {
  useUpdateWeeklyCollectionReportSettings,
  useWeeklyCollectionReportSettings,
} from '../api/use-settings';
import type { WeeklyCollectionReportSettings } from '../types';

export function WeeklyCollectionReportTab() {
  const { user } = useAuth();
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.COLLECTION_REPORT_MANAGE,
  );
  const query = useWeeklyCollectionReportSettings();
  const update = useUpdateWeeklyCollectionReportSettings();

  if (!canManage) return null;

  if (query.isPending) {
    return <Skeleton className="h-48 w-full" />;
  }
  if (query.isError || !query.data) {
    return (
      <QueryError
        message="Không thể tải cài đặt báo cáo thu hồi hàng tuần."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const settings = query.data;
  const save = (patch: Partial<WeeklyCollectionReportSettings>) =>
    update.mutate({ ...settings, ...patch });

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={BarChart3}
        title="Báo cáo thu hồi hàng tuần"
        description="Tổng hợp hoạt động thu hồi của tuần trước vào 08:00 thứ Hai."
      />
      <Card>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="weekly-report-enabled" className="leading-6">
              Bật báo cáo hàng tuần
            </Label>
            <Switch
              id="weekly-report-enabled"
              aria-label="Bật báo cáo hàng tuần"
              checked={settings.enabled}
              disabled={update.isPending}
              onCheckedChange={(enabled) => save({ enabled })}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="weekly-report-in-app">
                Thông báo trong ứng dụng
              </Label>
              <p className="mt-1 text-sm text-muted-foreground">
                Gửi cho OWNER và FINANCE_MANAGER đang hoạt động.
              </p>
            </div>
            <Switch
              id="weekly-report-in-app"
              aria-label="Thông báo trong ứng dụng"
              checked={settings.inAppEnabled}
              disabled={update.isPending}
              onCheckedChange={(inAppEnabled) => save({ inAppEnabled })}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="weekly-report-email">Email tổng hợp</Label>
              <p className="mt-1 text-sm text-muted-foreground">
                Chỉ gửi khi tổ chức đã kết nối SMTP.
              </p>
            </div>
            <Switch
              id="weekly-report-email"
              aria-label="Email tổng hợp"
              checked={settings.emailEnabled}
              disabled={update.isPending}
              onCheckedChange={(emailEnabled) => save({ emailEnabled })}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={update.isPending}
            onClick={() => save(settings)}
          >
            Lưu cài đặt
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
