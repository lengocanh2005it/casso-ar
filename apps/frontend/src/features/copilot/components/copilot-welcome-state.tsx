import {
  AlertCircle,
  ArrowUpRight,
  CircleAlert,
  Clock3,
  Inbox,
  LoaderCircle,
  type LucideIcon,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { formatDate, formatVND } from '@/lib/format';
import type {
  CopilotAttentionCard,
  CopilotAttentionCardSource,
} from '../types';

interface CardView {
  icon: LucideIcon;
  title: string;
  detail: string;
}

const EMPTY_DETAIL: Record<CopilotAttentionCard['kind'], string> = {
  EXCEPTION_QUEUE: 'Chưa có khoản chuyển tiền nào đang chờ xử lý.',
  LARGEST_OVERDUE: 'Chưa có khoản quá hạn nào.',
  TOP_RISK: 'Chưa có khoản nào có rủi ro cần lưu ý.',
};

const ERROR_DETAIL = 'Không tải được mục này.';

const GENERIC_TITLE: Record<CopilotAttentionCard['kind'], string> = {
  EXCEPTION_QUEUE: 'Exception Queue',
  LARGEST_OVERDUE: 'Quá hạn lớn nhất',
  TOP_RISK: 'Rủi ro cao nhất',
};

function toView(card: CopilotAttentionCard): CardView {
  if (card.status !== 'ready') {
    return {
      icon:
        card.kind === 'EXCEPTION_QUEUE'
          ? Inbox
          : card.kind === 'LARGEST_OVERDUE'
            ? Clock3
            : ShieldAlert,
      title: GENERIC_TITLE[card.kind],
      detail: '',
    };
  }
  switch (card.kind) {
    case 'EXCEPTION_QUEUE':
      return {
        icon: Inbox,
        title: `${card.count ?? 0} khoản chờ xử lý`,
        detail: 'Khoản chuyển tiền trong Exception Queue đang chờ xem xét.',
      };
    case 'LARGEST_OVERDUE': {
      const parts = [
        card.invoiceNumber,
        card.remainingAmount !== null
          ? `Còn nợ ${formatVND(card.remainingAmount)}`
          : null,
        card.dueDate ? `Hạn ${formatDate(card.dueDate)}` : null,
      ].filter(Boolean);
      return {
        icon: Clock3,
        title: `Quá hạn lớn nhất: ${card.customerName ?? ''}`,
        detail: parts.join(' • '),
      };
    }
    case 'TOP_RISK': {
      const parts = [
        card.riskScore !== null ? `Điểm rủi ro ${card.riskScore}/100` : null,
        ...card.reasons,
      ].filter(Boolean);
      return {
        icon: ShieldAlert,
        title: `Rủi ro cao nhất: ${card.customerName ?? ''}`,
        detail: parts.join(' • '),
      };
    }
  }
}

const cardShellClass =
  'flex min-h-20 items-start gap-3 rounded-2xl border border-border/80 bg-background/90 p-4 text-left shadow-card';

const KIND_ICON: Record<CopilotAttentionCard['kind'], LucideIcon> = {
  EXCEPTION_QUEUE: Inbox,
  LARGEST_OVERDUE: Clock3,
  TOP_RISK: ShieldAlert,
};

export function CopilotWelcomeState({
  sources,
  cardsDisabled = false,
  onSuggestionClick,
}: {
  sources: Array<CopilotAttentionCardSource | null>;
  cardsDisabled?: boolean;
  onSuggestionClick: (text: string) => void;
}) {
  return (
    <div className="relative isolate flex min-h-0 flex-1 flex-col justify-start gap-4 overflow-y-auto rounded-lg border border-primary/10 bg-gradient-to-br from-primary/5 via-background to-secondary/35 px-4 py-4 sm:justify-center sm:px-6 sm:py-5 max-sm:overflow-visible @container">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-lg"
      >
        <div className="absolute -right-16 -top-20 size-64 rounded-full bg-primary/5 blur-3xl" />
      </div>
      <div className="flex flex-col items-center text-center">
        <div className="mb-2 flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-chart-2 text-primary-foreground shadow-card ring-4 ring-primary/5 sm:mb-3 sm:size-12 sm:rounded-2xl sm:ring-8">
          <Sparkles className="size-5 sm:size-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Bạn muốn xử lý công nợ nào?
        </h2>
        <p className="mt-1.5 max-w-lg text-sm leading-6 text-muted-foreground max-sm:max-w-sm [@media(max-height:700px)]:hidden">
          Tra cứu khoản cần ưu tiên, xem tình trạng khách hàng hoặc soạn nháp
          nhắc thanh toán.
        </p>
      </div>

      <div className="w-full">
        <p className="mb-3 text-center text-xs font-medium text-muted-foreground">
          Việc cần xử lý
        </p>
        <div className="grid w-full gap-3 @3xl:grid-cols-3 @sm:max-3xl:grid-cols-2 @sm:max-3xl:[&>*]:col-span-1 @sm:max-3xl:[&>*:last-child:nth-child(odd)]:col-span-2">
          {sources.map((source) => {
            if (!source) return null;

            if (source.status === 'loading') {
              const KindIcon = KIND_ICON[source.kind];
              return (
                <div
                  key={source.kind}
                  aria-busy="true"
                  className={cardShellClass}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                    <KindIcon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-5 text-foreground">
                      {GENERIC_TITLE[source.kind]}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5 text-xs leading-5 text-muted-foreground">
                      <LoaderCircle
                        aria-hidden="true"
                        className="size-3 animate-spin"
                      />
                      Đang tải…
                    </span>
                  </span>
                </div>
              );
            }

            const card = source.card;
            const view: CardView = card
              ? toView(card)
              : {
                  icon: KIND_ICON[source.kind],
                  title: GENERIC_TITLE[source.kind],
                  detail: '',
                };
            const Icon = source.status === 'error' ? CircleAlert : view.icon;
            const detail =
              source.status === 'error'
                ? ERROR_DETAIL
                : source.status === 'empty'
                  ? EMPTY_DETAIL[source.kind]
                  : view.detail;
            const body = (
              <>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-5 text-foreground">
                    {view.title}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {detail}
                  </span>
                </span>
              </>
            );

            if (source.status !== 'ready' || !card) {
              return (
                <div key={source.kind} className={cardShellClass}>
                  {body}
                  {source.status === 'error' && (
                    <AlertCircle
                      aria-hidden="true"
                      className="mt-0.5 size-4 shrink-0 text-destructive/70"
                    />
                  )}
                </div>
              );
            }

            return (
              <button
                key={source.kind}
                type="button"
                disabled={cardsDisabled}
                onClick={() => onSuggestionClick(card.prompt)}
                className={`${cardShellClass} group transition-[border-color,background-color,box-shadow,transform] motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none hover:border-primary/35 hover:bg-background hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`}
              >
                {body}
                <ArrowUpRight
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground/70 transition-colors group-hover:text-primary"
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
