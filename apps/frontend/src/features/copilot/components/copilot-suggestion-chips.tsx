import { Sparkles } from 'lucide-react';

/**
 * Follow-up question chips under an answer. A click only fills the composer:
 * the user reviews and sends, so a chip never spends an AI turn.
 */
export function CopilotSuggestionChips({
  suggestions,
  onSelect,
}: {
  suggestions: string[];
  onSelect: (suggestion: string) => void;
}) {
  if (suggestions.length === 0) return null;

  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Gợi ý câu hỏi tiếp theo">
      {suggestions.map((suggestion) => (
        <li key={suggestion}>
          <button
            type="button"
            onClick={() => onSelect(suggestion)}
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-left text-xs leading-5 text-foreground/90 transition-colors duration-150 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <Sparkles
              aria-hidden="true"
              className="size-3 shrink-0 text-primary"
            />
            <span className="line-clamp-2">{suggestion}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
