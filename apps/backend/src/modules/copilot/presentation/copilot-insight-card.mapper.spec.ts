import type { CopilotMessageRecord } from '../application/conversation-repository.port';
import { toCopilotInsightCards } from './copilot-insight-card.mapper';

const row = {
  receivableId: 'rec-secret',
  customerId: 'customer-secret',
  customerName: 'An Phát',
  invoiceNumber: 'HD-001',
  remainingAmount: 13000000,
  dueDate: '2026-12-01T00:00:00Z',
};
function message(
  output: unknown = { items: [row], hasMore: false, nextCursor: null },
  input: unknown = {},
): CopilotMessageRecord {
  return {
    id: 'message-1',
    organizationId: 'org-1',
    conversationId: 'chat-1',
    role: 'ASSISTANT',
    content: 'Công nợ quá hạn',
    createdAt: new Date('2026-12-03T10:00:00Z'),
    toolCalls: [
      { id: 'call-1', name: 'findOverdueReceivables', input, output },
    ],
  };
}
it('projects overdue rows without routing identifiers', () => {
  const [card] = toCopilotInsightCards(message());
  expect(card).toMatchObject({
    kind: 'OVERDUE',
    recordedAt: '2026-12-03T10:00:00.000Z',
    items: [
      { customerName: 'An Phát', remainingAmount: 13000000, overdueDays: 2 },
    ],
    continuationPrompt: null,
  });
  expect(JSON.stringify(card)).not.toContain('rec-secret');
  expect(JSON.stringify(card)).not.toContain('customer-secret');
});
it('rejects impossible calendar dates but retains valid siblings', () => {
  const [card] = toCopilotInsightCards(
    message({ items: [{ ...row, dueDate: '2026-02-31T00:00:00Z' }, row] }),
  );
  expect(card.items).toHaveLength(1);
});
it.each([
  null,
  [],
  { items: [] },
  { items: [row], error: 'provider failed' },
  { items: 'legacy' },
])('ignores unusable outputs %p', (output) => {
  expect(toCopilotInsightCards(message(output))).toEqual([]);
});
it.each(['USER', 'TOOL'] as const)('ignores %s role', (role) =>
  expect(toCopilotInsightCards({ ...message(), role })).toEqual([]),
);
it('ignores null calls and unsupported tools', () => {
  expect(toCopilotInsightCards({ ...message(), toolCalls: null })).toEqual([]);
  const record = message();
  record.toolCalls![0].name = 'unknown';
  expect(toCopilotInsightCards(record)).toEqual([]);
});
it.each([NaN, Infinity, -1, 1.2, Number.MAX_SAFE_INTEGER + 1, '1200'])(
  'rejects unsafe money %p',
  (remainingAmount) => {
    expect(
      toCopilotInsightCards(message({ items: [{ ...row, remainingAmount }] })),
    ).toEqual([]);
  },
);
it('redacts exact identifiers and UUIDs in all business context, preserving quoted labels as data', () => {
  const [card] = toCopilotInsightCards(
    message({
      items: [
        {
          ...row,
          customerName:
            'An "Phát"\nrec-secret 77b1de38-2ace-4b6d-b6b3-cf81d70b1024',
          invoiceNumber: 'customer-secret',
        },
      ],
    }),
  );
  expect(card.items[0]).toMatchObject({
    customerName: 'An "Phát"',
    invoiceNumber: null,
  });
  expect(card.items[0].prompts[0].prompt).toContain(
    JSON.stringify('An "Phát"'),
  );
  expect(JSON.stringify(card)).not.toMatch(
    /rec-secret|customer-secret|77b1de38/,
  );
});
it('drops labels that redact to empty and bounds usable rows to ten', () => {
  const [card] = toCopilotInsightCards(
    message({
      items: [
        { ...row, customerName: 'rec-secret' },
        ...Array.from({ length: 12 }, () => row),
      ],
    }),
  );
  expect(card.items).toHaveLength(10);
});
it('uses the recorded Ho Chi Minh calendar day, independent of the current clock', () => {
  const record = {
    ...message({ items: [{ ...row, dueDate: '2026-12-01T16:59:00Z' }] }),
    createdAt: new Date('2026-12-01T17:01:00Z'),
  };
  jest.useFakeTimers().setSystemTime(new Date('2030-01-01'));
  try {
    expect(toCopilotInsightCards(record)[0].items[0]).toMatchObject({
      overdueDays: 1,
    });
  } finally {
    jest.useRealTimers();
  }
});
it('only continues due-date pages with a usable cursor and sanitized human search', () => {
  const output = {
    items: [row],
    hasMore: true,
    nextCursor: { dueDate: row.dueDate, receivableId: 'cursor-secret' },
  };
  const [card] = toCopilotInsightCards(
    message(output, { search: 'An Phát cursor-secret' }),
  );
  expect(card).toMatchObject({
    continuationPrompt: {
      intent: 'CONTINUE',
      prompt: 'Xem tiếp công nợ quá hạn theo tìm kiếm "An Phát".',
    },
  });
  expect(
    toCopilotInsightCards(message(output, { sortBy: 'amount_desc' }))[0],
  ).toHaveProperty('continuationPrompt', null);
  expect(
    toCopilotInsightCards(message({ ...output, nextCursor: null }))[0],
  ).toHaveProperty('continuationPrompt', null);
});
