import type { GuidedEvent } from '../types';
export function GuidedEventTimeline({ events }: { events: GuidedEvent[] }) {
  return (
    <ol aria-label="Lịch sử nhắc thanh toán" className="space-y-2">
      {events.map((event) => (
        <li
          key={`${event.step}-${event.customerName ?? ''}-${event.invoiceNumber ?? ''}-${event.dueDate ?? ''}`}
          className="rounded border p-3 text-sm"
        >
          <strong>{event.step}</strong>
          {event.customerName && <span> · {event.customerName}</span>}
          {event.invoiceNumber && <span> · {event.invoiceNumber}</span>}
          {event.reason && (
            <p className="text-muted-foreground">{event.reason}</p>
          )}
        </li>
      ))}
    </ol>
  );
}
