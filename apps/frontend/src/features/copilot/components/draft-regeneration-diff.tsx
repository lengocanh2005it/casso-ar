import { diffLines, diffWords } from 'diff';

export function htmlToPlainText(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ');
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  return parsed.body.textContent ?? '';
}

export function normalizePlainText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function isRegenerationUnchanged(
  proposal: { subject: string; bodyHtml: string },
  baseline: { subject: string; bodyHtml: string },
): boolean {
  return (
    proposal.subject.trim() === baseline.subject.trim() &&
    normalizePlainText(htmlToPlainText(proposal.bodyHtml)) ===
      normalizePlainText(htmlToPlainText(baseline.bodyHtml))
  );
}

type DiffPart = { value: string; added?: boolean; removed?: boolean };

function renderParts(parts: DiffPart[], side: 'before' | 'after') {
  const occurrences = new Map<string, number>();
  return parts
    .filter((part) => (side === 'before' ? !part.added : !part.removed))
    .map((part) => {
      const occurrence = (occurrences.get(part.value) ?? 0) + 1;
      occurrences.set(part.value, occurrence);
      return (
        <span
          key={`${part.value}-${occurrence}`}
          className={
            part.removed
              ? 'bg-destructive/10'
              : part.added
                ? 'bg-success/10'
                : undefined
          }
        >
          {part.removed && <span className="sr-only">đã xóa: </span>}
          {part.added && <span className="sr-only">đã thêm: </span>}
          {part.value}
        </span>
      );
    });
}

export function DraftRegenerationDiff({
  baselineSubject,
  baselineBodyText,
  proposalSubject,
  proposalBodyText,
}: {
  baselineSubject: string;
  baselineBodyText: string;
  proposalSubject: string;
  proposalBodyText: string;
}) {
  const subjectParts = diffLines(baselineSubject, proposalSubject);
  const bodyParts = diffWords(baselineBodyText, proposalBodyText);
  return (
    <section
      aria-label="So sánh bản nháp tái tạo"
      className="grid gap-3 md:grid-cols-2"
    >
      <div className="space-y-2 rounded-md border p-3">
        <h3 className="text-sm font-medium">Trước</h3>
        <p className="font-medium">{renderParts(subjectParts, 'before')}</p>
        <div className="text-sm whitespace-pre-wrap">
          {renderParts(bodyParts, 'before')}
        </div>
      </div>
      <div className="space-y-2 rounded-md border p-3">
        <h3 className="text-sm font-medium">Sau</h3>
        <p className="font-medium">{renderParts(subjectParts, 'after')}</p>
        <div className="text-sm whitespace-pre-wrap">
          {renderParts(bodyParts, 'after')}
        </div>
      </div>
    </section>
  );
}
