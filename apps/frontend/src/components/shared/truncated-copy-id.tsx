import { toast } from 'sonner';
import { TooltipLabel } from '@/components/shared/tooltip-label';

export function TruncatedCopyId({ id }: { id: string }) {
  async function copyId() {
    try {
      await navigator.clipboard.writeText(id);
      toast.success('Đã sao chép mã.');
    } catch {
      toast.error('Không thể sao chép mã.');
    }
  }

  return (
    <TooltipLabel label={id} side="top">
      <button
        type="button"
        aria-label={`Sao chép mã ${id}`}
        className="inline-flex min-h-6 items-center whitespace-nowrap rounded-sm font-mono text-xs underline decoration-dotted underline-offset-2 transition-colors duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11"
        translate="no"
        onClick={() => void copyId()}
      >
        {id.slice(0, 8)}…
      </button>
    </TooltipLabel>
  );
}
