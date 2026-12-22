import {
  type DraftLanguage,
  type DraftTone,
  Permission,
} from '@casso-ar/shared-types';
import { Bot } from 'lucide-react';
import { SectionHeading } from '@/components/layout/section-heading';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { QueryError } from '@/components/ui/query-error';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import {
  useCopilotSettings,
  useUpdateCopilotSettings,
} from '@/features/copilot/api/use-copilot-settings';
import {
  DRAFT_CHOICE_DEFAULT_VALUE,
  DRAFT_LANGUAGE_OPTIONS,
  DRAFT_TONE_OPTIONS,
} from '@/features/copilot/types';
import { hasPermission } from '@/lib/rbac';
import { CopilotMemorySection } from './copilot-memory-section';

function choiceValue(value: string | null): string {
  return value ?? DRAFT_CHOICE_DEFAULT_VALUE;
}

function fromChoiceValue<T extends string>(
  options: Array<{ value: T | null; label: string }>,
  value: string,
): T | null {
  return (
    options.find((option) => choiceValue(option.value) === value)?.value ?? null
  );
}

export function CopilotSettingsTab() {
  return (
    <div className="space-y-8">
      <OrganizationDefaults />
      <CopilotMemorySection />
    </div>
  );
}

function OrganizationDefaults() {
  const { user } = useAuth();
  const canManage = hasPermission(
    user?.role ?? null,
    Permission.REMINDER_POLICY_WRITE,
  );
  const query = useCopilotSettings();
  const update = useUpdateCopilotSettings();

  if (!canManage) {
    return (
      <div className="space-y-4">
        <SectionHeading
          icon={Bot}
          title="Mặc định Copilot"
          description="Giọng điệu và ngôn ngữ nháp mặc định của tổ chức."
        />
        <p className="text-sm text-muted-foreground">
          Bạn không có quyền quản lý mặc định Copilot.
        </p>
      </div>
    );
  }

  if (query.isPending) {
    return <Skeleton className="h-48 w-full" />;
  }
  if (query.isError || !query.data) {
    return (
      <QueryError
        message="Không thể tải mặc định Copilot."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const settings = query.data;
  // Only the changed field is sent: the cached object may be stale next to
  // another manager's save, and spreading it would silently revert theirs.
  const save = (patch: Partial<typeof settings>) => update.mutate(patch);

  return (
    <div className="space-y-4">
      <SectionHeading
        icon={Bot}
        title="Mặc định Copilot"
        description="Giọng điệu và ngôn ngữ nháp mặc định của tổ chức. Người dùng vẫn có thể đổi tạm cho từng lượt trong ô hỏi."
      />
      <Card>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="copilot-default-tone">Giọng điệu mặc định</Label>
            <Select
              value={choiceValue(settings.defaultTone)}
              disabled={update.isPending}
              onValueChange={(value) =>
                save({
                  defaultTone: fromChoiceValue<DraftTone>(
                    DRAFT_TONE_OPTIONS,
                    value,
                  ),
                })
              }
            >
              <SelectTrigger
                id="copilot-default-tone"
                aria-label="Giọng điệu mặc định"
                className="w-full max-w-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRAFT_TONE_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.label}
                    value={choiceValue(option.value)}
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="copilot-default-language">Ngôn ngữ mặc định</Label>
            <Select
              value={choiceValue(settings.defaultLanguage)}
              disabled={update.isPending}
              onValueChange={(value) =>
                save({
                  defaultLanguage: fromChoiceValue<DraftLanguage>(
                    DRAFT_LANGUAGE_OPTIONS,
                    value,
                  ),
                })
              }
            >
              <SelectTrigger
                id="copilot-default-language"
                aria-label="Ngôn ngữ mặc định"
                className="w-full max-w-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DRAFT_LANGUAGE_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.label}
                    value={choiceValue(option.value)}
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
