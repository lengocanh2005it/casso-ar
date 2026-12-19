import { Permission } from '@casso-ar/shared-types';
import {
  BarChart3,
  Bot,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Lock,
  Mail,
  Palette,
  ScrollText,
  Server,
  Settings as SettingsIcon,
  Users,
  Webhook,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { PageHeading } from '@/components/layout/page-heading';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/auth-context';
import { hasPermission } from '@/lib/rbac';
import { useUrlQueryParams } from '@/lib/use-url-query-params';
import { cn } from '@/lib/utils';
import { AppearanceTab } from '../components/appearance-tab';
import { CopilotSettingsTab } from '../components/copilot-settings-tab';
import { SmtpTab } from '../components/smtp-tab';
import { WeeklyCollectionReportTab } from '../components/weekly-collection-report-tab';

const BillingTab = lazy(() =>
  import('../components/billing-tab').then((m) => ({ default: m.BillingTab })),
);
const UsersTab = lazy(() =>
  import('../components/users-tab').then((m) => ({ default: m.UsersTab })),
);
const EmailTemplatesTab = lazy(() =>
  import('../components/email-templates-tab').then((m) => ({
    default: m.EmailTemplatesTab,
  })),
);
const AuditLogTab = lazy(() =>
  import('@/features/audit-logs/components/audit-log-tab').then((m) => ({
    default: m.AuditLogTab,
  })),
);
const WebhookInboxTab = lazy(() =>
  import('@/features/webhook-inbox/components/webhook-inbox-tab').then((m) => ({
    default: m.WebhookInboxTab,
  })),
);

const TAB_SKELETON = <Skeleton className="h-48 w-full" />;

type SettingsTabConfig = {
  value: string;
  label: string;
  icon: typeof Palette;
  render: () => React.ReactNode;
  locked?: boolean;
};

function useSettingsTabs(): SettingsTabConfig[] {
  const { user } = useAuth();
  const role = user?.role;

  return useMemo(
    () => [
      {
        value: 'appearance',
        label: 'Giao diện',
        icon: Palette,
        render: () => <AppearanceTab />,
      },
      {
        value: 'billing',
        label: 'Thanh toán',
        icon: CreditCard,
        locked: !hasPermission(role, Permission.SUBSCRIPTION_MANAGE),
        render: () => (
          <Suspense fallback={TAB_SKELETON}>
            <BillingTab />
          </Suspense>
        ),
      },
      {
        value: 'users',
        label: 'Người dùng',
        icon: Users,
        locked: !hasPermission(role, Permission.USER_MANAGE),
        render: () => (
          <Suspense fallback={TAB_SKELETON}>
            <UsersTab />
          </Suspense>
        ),
      },
      {
        value: 'templates',
        label: 'Mẫu email',
        icon: Mail,
        locked: !hasPermission(role, Permission.EMAIL_TEMPLATE_READ),
        render: () => (
          <Suspense fallback={TAB_SKELETON}>
            <EmailTemplatesTab />
          </Suspense>
        ),
      },
      {
        value: 'smtp',
        label: 'Email riêng',
        icon: Server,
        locked: !hasPermission(role, Permission.ORGANIZATION_SMTP_MANAGE),
        render: () => <SmtpTab />,
      },
      {
        value: 'weekly-report',
        label: 'Báo cáo thu hồi',
        icon: BarChart3,
        locked: !hasPermission(role, Permission.COLLECTION_REPORT_MANAGE),
        render: () => <WeeklyCollectionReportTab />,
      },
      {
        value: 'copilot',
        label: 'Copilot',
        icon: Bot,
        locked: !hasPermission(role, Permission.REMINDER_POLICY_WRITE),
        render: () => <CopilotSettingsTab />,
      },
      {
        value: 'audit-log',
        label: 'Nhật ký hoạt động',
        icon: ScrollText,
        locked: !hasPermission(role, Permission.AUDIT_LOG_READ),
        render: () => (
          <Suspense fallback={TAB_SKELETON}>
            <AuditLogTab />
          </Suspense>
        ),
      },
      {
        value: 'webhook-inbox',
        label: 'Giao dịch nhận vào',
        icon: Webhook,
        locked: !hasPermission(role, Permission.WEBHOOK_INBOX_READ),
        render: () => (
          <Suspense fallback={TAB_SKELETON}>
            <WebhookInboxTab />
          </Suspense>
        ),
      },
    ],
    [role],
  );
}

import { PendingOwnershipTransferBanner } from '../components/pending-ownership-transfer-banner';

export function SettingsPage() {
  const { user } = useAuth();
  const tabs = useSettingsTabs();
  const [mobileTabsExpanded, setMobileTabsExpanded] = useState(false);
  const { searchParams, setParam } = useUrlQueryParams();
  const activeTab = searchParams.get('tab');

  const defaultTab = useMemo(
    () => tabs.find((t) => !t.locked)?.value ?? 'appearance',
    [tabs],
  );

  useEffect(() => {
    const current = tabs.find((t) => t.value === activeTab);
    if (current?.locked) {
      setParam('tab', defaultTab);
    }
  }, [activeTab, defaultTab, tabs, setParam]);

  const resolvedTab =
    tabs.find((t) => t.value === activeTab && !t.locked)?.value ?? defaultTab;
  const compactMobileTabs = useMemo(() => {
    const firstTabs = tabs.slice(0, 2);
    if (firstTabs.some((tab) => tab.value === resolvedTab)) return firstTabs;

    const firstTab = firstTabs[0];
    const activeTabConfig = tabs.find((tab) => tab.value === resolvedTab);
    return firstTab && activeTabConfig
      ? [firstTab, activeTabConfig]
      : firstTabs;
  }, [resolvedTab, tabs]);
  const compactMobileTabValues = new Set(
    compactMobileTabs.map((tab) => tab.value),
  );
  const hiddenMobileTabCount = tabs.length - compactMobileTabs.length;

  function handleTabChange(value: string) {
    setMobileTabsExpanded(false);
    setParam('tab', value);
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="QUẢN LÝ TÀI KHOẢN"
        title="Cài đặt"
        description="Quản lý tài khoản và cấu hình hệ thống"
        icon={SettingsIcon}
        tone="info"
      />
      <PendingOwnershipTransferBanner organizationId={user?.organizationId} />
      <Tabs value={resolvedTab} onValueChange={handleTabChange}>
        <TabsList
          id="settings-tabs-list"
          className="tabs-scrollable w-fit max-w-full justify-start gap-1 overflow-x-auto rounded-lg bg-muted p-1 shadow-card max-xl:grid max-xl:!h-auto max-xl:w-full max-xl:max-w-none max-xl:grid-cols-2 max-xl:overflow-visible"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                disabled={tab.locked}
                className={cn(
                  'shrink-0 gap-1.5 max-xl:h-auto max-xl:min-h-11 max-xl:min-w-0 max-xl:justify-start max-xl:whitespace-normal max-xl:px-3 max-xl:text-xs',
                  !mobileTabsExpanded &&
                    !compactMobileTabValues.has(tab.value) &&
                    'max-xl:hidden',
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.locked && <Lock className="size-3 opacity-50" />}
              </TabsTrigger>
            );
          })}
        </TabsList>
        <div className="xl:hidden">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11 w-full justify-center"
            aria-expanded={mobileTabsExpanded}
            aria-controls="settings-tabs-list"
            onClick={() => setMobileTabsExpanded((expanded) => !expanded)}
          >
            {mobileTabsExpanded ? (
              <>
                <ChevronUp aria-hidden="true" />
                Thu gọn
              </>
            ) : (
              <>
                <ChevronDown aria-hidden="true" />
                Xem thêm {hiddenMobileTabCount} mục
              </>
            )}
          </Button>
        </div>

        {tabs.map((tab) => (
          <TabsContent key={tab.value} value={tab.value} className="mt-4">
            {resolvedTab === tab.value ? tab.render() : null}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
