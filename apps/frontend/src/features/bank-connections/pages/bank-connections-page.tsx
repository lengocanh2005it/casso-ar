import { Landmark } from 'lucide-react';
import { PageHeading } from '@/components/layout/page-heading';
import { SectionCard } from '@/components/layout/section-card';
import { Button } from '@/components/ui/button';
import { TableSkeleton } from '@/components/ui/skeleton';
import { usePollConnections } from '../api/use-bank-connections';
import { ConnectDialog } from '../components/connect-dialog';
import {
  ConnectionActions,
  ConnectionTable,
  hasSeveralAuthorizations,
} from '../components/connection-table';

export function BankConnectionsPage() {
  const connectionsQuery = usePollConnections();
  const items = connectionsQuery.data?.items ?? [];
  const actions = <ConnectionActions connections={items} />;
  const inBody = hasSeveralAuthorizations(items);

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="TÍCH HỢP"
        title="Kết nối ngân hàng"
        description={
          <>
            Kết nối <span className="text-primary">Casso Flow</span> để tự động
            đồng bộ giao dịch ngân hàng.
          </>
        }
        icon={Landmark}
        tone="info"
        actions={
          connectionsQuery.data && connectionsQuery.data.items.length > 0 ? (
            <ConnectDialog />
          ) : undefined
        }
      />
      <SectionCard
        icon={Landmark}
        title="Trạng thái kết nối"
        description="Theo dõi quyền truy cập và lần đồng bộ gần nhất."
        action={inBody ? null : actions}
      >
        {connectionsQuery.isPending && <TableSkeleton rows={3} />}
        {connectionsQuery.isError && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-destructive">Không thể tải kết nối ngân hàng.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={connectionsQuery.isFetching}
              onClick={() => void connectionsQuery.refetch()}
            >
              {connectionsQuery.isFetching ? 'Đang thử lại…' : 'Thử lại'}
            </Button>
          </div>
        )}
        {inBody && <div className="mb-4">{actions}</div>}
        {connectionsQuery.data && <ConnectionTable connections={items} />}
      </SectionCard>
    </div>
  );
}
