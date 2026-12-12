import {
  ArrowUpRight,
  CircleDollarSign,
  Clock3,
  Mail,
  Sparkles,
} from 'lucide-react';

const SUGGESTIONS = [
  {
    question: 'Khách hàng nào đang có công nợ cao nhất?',
    detail: 'Ưu tiên khoản phải thu có giá trị lớn.',
    icon: CircleDollarSign,
  },
  {
    question: 'Khách hàng nào đang có công nợ quá hạn?',
    detail: 'Tìm khoản cần được nhắc thanh toán.',
    icon: Clock3,
  },
  {
    question: 'Soạn email nhắc thanh toán cho hoá đơn quá hạn',
    detail: 'Xem lại bản nháp trước khi gửi.',
    icon: Mail,
  },
];

export function CopilotWelcomeState({
  onSuggestionClick,
}: {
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
          Gợi ý câu hỏi
        </p>
        <div className="grid w-full gap-3 @3xl:grid-cols-3 @sm:max-3xl:grid-cols-2 @sm:max-3xl:[&>*]:col-span-1 @sm:max-3xl:[&>*:last-child:nth-child(odd)]:col-span-2">
          {SUGGESTIONS.map(({ question, detail, icon: Icon }) => (
            <button
              key={question}
              type="button"
              onClick={() => onSuggestionClick(question)}
              className="group flex min-h-20 items-start gap-3 rounded-2xl border border-border/80 bg-background/90 p-4 text-left shadow-card transition-[border-color,background-color,box-shadow,transform] motion-safe:hover:-translate-y-0.5 motion-reduce:transition-none hover:border-primary/35 hover:bg-background hover:shadow-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium leading-5 text-foreground">
                  {question}
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {detail}
                </span>
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground/70 transition-colors group-hover:text-primary"
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
