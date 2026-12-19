import type { CopilotMessageRecord } from '../application/conversation-repository.port';
import {
  toCopilotEntityReferences,
  toCopilotSuggestions,
} from './copilot-turn-extras.mapper';

const overdueItem = {
  receivableId: 'rec-secret',
  customerId: 'customer-secret',
  customerName: 'An Phát',
  invoiceNumber: 'HD-001',
  remainingAmount: 13000000,
  dueDate: '2026-12-01T00:00:00Z',
};

const exceptionItem = {
  bankTransactionId: 'bt-secret',
  amount: 5000000,
  date: '2026-12-02T03:00:00Z',
  transferContent: 'CK 123',
  status: 'PENDING_REVIEW',
  isAmbiguousMatch: true,
  hasMatchingCandidate: true,
  candidate: {
    customerName: 'An Phát',
    invoiceNumber: 'HD-001',
    remainingAmount: 4000000,
  },
  aiMatchingRecommendationReason: null,
  payerName: 'Nguyen Van A',
  payerLinkedCustomers: ['An Phát'],
};

function message(
  name: string,
  output: unknown,
  input: unknown = {},
  role: CopilotMessageRecord['role'] = 'ASSISTANT',
): CopilotMessageRecord {
  return {
    id: 'message-1',
    organizationId: 'org-secret',
    conversationId: 'chat-1',
    role,
    content: 'Câu trả lời',
    createdAt: new Date('2026-12-03T10:00:00Z'),
    toolCalls: [{ id: 'call-1', name, input, output }],
  };
}

describe('toCopilotSuggestions', () => {
  it('suggests follow-ups from overdue rows, in Vietnamese, without raw ids', () => {
    const suggestions = toCopilotSuggestions(
      message('findOverdueReceivables', {
        items: [overdueItem],
        hasMore: false,
        nextCursor: null,
      }),
    );

    expect(suggestions).toEqual([
      'Xem lịch sử thanh toán của khách hàng "An Phát".',
      'Soạn email nhắc thanh toán cho khách hàng "An Phát".',
    ]);
    expect(suggestions.join(' ')).not.toContain('rec-secret');
    expect(suggestions.join(' ')).not.toContain('customer-secret');
  });

  it('adds a continuation suggestion only when the overdue page has more', () => {
    const suggestions = toCopilotSuggestions(
      message('findOverdueReceivables', {
        items: [overdueItem],
        hasMore: true,
        nextCursor: {
          dueDate: overdueItem.dueDate,
          receivableId: 'rec-secret',
        },
      }),
    );

    expect(suggestions).toContain('Xem tiếp công nợ quá hạn.');
    expect(suggestions).toHaveLength(3);
  });

  it('keeps only read-only follow-ups when the user cannot send reminders', () => {
    const overdue = toCopilotSuggestions(
      message('findOverdueReceivables', {
        items: [overdueItem],
        hasMore: true,
        nextCursor: null,
      }),
      false,
    );
    expect(overdue).toEqual([
      'Xem lịch sử thanh toán của khách hàng "An Phát".',
      'Xem tiếp công nợ quá hạn.',
    ]);

    expect(
      toCopilotSuggestions(
        message('rankReceivablesByRisk', { items: [overdueItem] }),
        false,
      ),
    ).toEqual(['Giải thích rủi ro của khách hàng "An Phát".']);
  });

  it('keeps the reminder suggestion when the user can send reminders', () => {
    expect(
      toCopilotSuggestions(
        message('findOverdueReceivables', { items: [overdueItem] }),
        true,
      ),
    ).toContain('Soạn email nhắc thanh toán cho khách hàng "An Phát".');
  });

  it('caps at three suggestions across several tool calls and dedupes', () => {
    const record = message('findOverdueReceivables', {
      items: [overdueItem],
      hasMore: true,
      nextCursor: null,
    });
    record.toolCalls = [
      ...(record.toolCalls ?? []),
      {
        id: 'call-2',
        name: 'findOverdueReceivables',
        input: {},
        output: { items: [overdueItem], hasMore: true, nextCursor: null },
      },
    ];

    const suggestions = toCopilotSuggestions(record);
    expect(suggestions).toHaveLength(3);
    expect(new Set(suggestions).size).toBe(3);
  });

  it('suggests a continuation for a paged Exception Queue result', () => {
    const suggestions = toCopilotSuggestions(
      message('getExceptionQueueItems', {
        items: [exceptionItem],
        page: 1,
        hasMore: true,
      }),
    );

    expect(suggestions).toEqual(['Xem tiếp Exception Queue.']);
  });

  it('suggests explaining a cash-flow snapshot', () => {
    expect(
      toCopilotSuggestions(message('getCashFlowSnapshot', { dashboard: {} })),
    ).toEqual(['Giải thích thay đổi dòng tiền tháng này.']);
  });

  it('does not suggest a cash-flow comparison for a sales-only snapshot', () => {
    expect(
      toCopilotSuggestions(
        message('getCashFlowSnapshot', {
          scope: 'assigned_receivables',
          dashboard: { topOverdueCustomers: [] },
          aging: [],
        }),
      ),
    ).toEqual([]);
  });

  it.each([
    ['unknown tool', message('unknownTool', { items: [overdueItem] })],
    [
      'empty items',
      message('findOverdueReceivables', { items: [], hasMore: false }),
    ],
    [
      'errored output',
      message('findOverdueReceivables', { error: 'provider failed' }),
    ],
    [
      'non-assistant role',
      message('findOverdueReceivables', { items: [overdueItem] }, {}, 'USER'),
    ],
  ])('returns nothing for %s', (_label, record) => {
    expect(toCopilotSuggestions(record)).toEqual([]);
  });
});

describe('toCopilotEntityReferences', () => {
  it('maps overdue rows to receivable and customer references with readable labels', () => {
    const references = toCopilotEntityReferences(
      message('findOverdueReceivables', { items: [overdueItem] }),
    );

    expect(references).toEqual([
      { type: 'RECEIVABLE', id: 'rec-secret', label: 'HD-001' },
      { type: 'CUSTOMER', id: 'customer-secret', label: 'An Phát' },
    ]);
    expect(JSON.stringify(references)).not.toContain('org-secret');
  });

  it('falls back to the customer name when a receivable has no invoice number', () => {
    const references = toCopilotEntityReferences(
      message('findOverdueReceivables', {
        items: [{ ...overdueItem, invoiceNumber: null }],
      }),
    );

    expect(references[0]).toMatchObject({
      type: 'RECEIVABLE',
      label: expect.stringContaining('An Phát'),
    });
  });

  it('dedupes by type and id and caps the list at five', () => {
    const items = Array.from({ length: 6 }, (_, index) => ({
      ...overdueItem,
      receivableId: `rec-${index}`,
      customerId: 'customer-secret',
    }));
    const references = toCopilotEntityReferences(
      message('findOverdueReceivables', { items: [...items, items[0]] }),
    );

    expect(references).toHaveLength(5);
    expect(references.filter((ref) => ref.type === 'CUSTOMER')).toHaveLength(1);
  });

  it('maps Exception Queue transfers to a queue reference labelled by amount and date', () => {
    const [reference] = toCopilotEntityReferences(
      message('getExceptionQueueItems', { items: [exceptionItem] }),
    );

    expect(reference.type).toBe('EXCEPTION_QUEUE');
    expect(reference.id).toBe('bt-secret');
    expect(reference.label).toContain('5.000.000');
    expect(reference.label).toContain('02/12/2026');
    expect(reference.label).not.toContain('bt-secret');
  });

  it('ignores a message without tool calls', () => {
    expect(
      toCopilotEntityReferences({
        ...message('findOverdueReceivables', {}),
        toolCalls: null,
      }),
    ).toEqual([]);
  });
});
