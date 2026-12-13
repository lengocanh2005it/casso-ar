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
  if (record.toolCalls) record.toolCalls[0].name = 'unknown';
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
    toCopilotInsightCards(
      message(output, { sortBy: 'amount_desc', cursor: {} }),
    )[0],
  ).toHaveProperty('continuationPrompt', null);
  expect(
    toCopilotInsightCards(message({ ...output, nextCursor: null }))[0],
  ).toHaveProperty('continuationPrompt', null);
});
function toolMessage(name: string, output: unknown): CopilotMessageRecord {
  return {
    ...message(),
    toolCalls: [{ id: 'call-1', name, input: {}, output }],
  };
}
it('adds an explain prompt with item context to every card type', () => {
  const explain = {
    intent: 'EXPLAIN',
    label: 'Giải thích',
    prompt:
      'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại.',
  };
  expect(toCopilotInsightCards(message())[0].items[0].prompts).toContainEqual({
    ...explain,
    prompt: `${explain.prompt} Số ngày quá hạn ghi trong thẻ: 2 ngày.`,
  });
  expect(
    toCopilotInsightCards(
      toolMessage('rankReceivablesByRisk', {
        items: [
          {
            ...row,
            riskScore: 75,
            riskBand: 'HIGH',
            reasons: [
              { code: 'OPEN_DISPUTE', message: 'Có tranh chấp đang mở' },
            ],
          },
        ],
      }),
    )[0].items[0].prompts,
  ).toContainEqual({
    ...explain,
    prompt: `${explain.prompt} Điểm rủi ro ghi trong thẻ: 75/100. Yếu tố rủi ro ghi trong thẻ: Có tranh chấp đang mở.`,
  });
  expect(
    toCopilotInsightCards(
      toolMessage('flagUnusualPaymentPatterns', {
        items: [
          {
            kind: 'SHORTFALL',
            customerName: row.customerName,
            invoiceNumber: row.invoiceNumber,
            paymentAmount: 9000000,
            expectedAmount: 10000000,
            shortfallAmount: 1000000,
          },
        ],
        dataWarnings: [],
      }),
    )[0].items[0].prompts,
  ).toContainEqual({
    ...explain,
    prompt: `${explain.prompt} Dấu hiệu bất thường ghi trong thẻ: Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.`,
  });
});
it('keeps an explain prompt for invoice-only unusual findings', () => {
  const [card] = toCopilotInsightCards(
    toolMessage('flagUnusualPaymentPatterns', {
      items: [
        {
          kind: 'SHORTFALL',
          customerName: null,
          invoiceNumber: row.invoiceNumber,
          paymentAmount: 9000000,
          expectedAmount: 10000000,
          shortfallAmount: 1000000,
        },
      ],
      dataWarnings: [],
    }),
  );
  expect(card.items[0].prompts).toEqual([
    {
      intent: 'EXPLAIN',
      label: 'Giải thích',
      prompt:
        'Giải thích khoản phải thu của hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại. Dấu hiệu bất thường ghi trong thẻ: Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.',
    },
  ]);
});
it('projects risk score and reason messages without recomputing', () => {
  expect(
    toCopilotInsightCards(
      toolMessage('rankReceivablesByRisk', {
        items: [
          {
            ...row,
            riskScore: 75,
            riskBand: 'HIGH',
            reasons: [
              { code: 'OPEN_DISPUTE', message: 'Có tranh chấp đang mở' },
            ],
          },
        ],
      }),
    )[0],
  ).toMatchObject({
    kind: 'RISK',
    items: [
      { riskScore: 75, riskBand: 'HIGH', reasons: ['Có tranh chấp đang mở'] },
    ],
  });
});

it('projects grounded shortfall amounts in Vietnamese', () => {
  const [card] = toCopilotInsightCards(
    toolMessage('flagUnusualPaymentPatterns', {
      items: [
        {
          kind: 'SHORTFALL',
          customerName: row.customerName,
          invoiceNumber: row.invoiceNumber,
          paymentAmount: 9000000,
          expectedAmount: 10000000,
          shortfallAmount: 1000000,
        },
      ],
      dataWarnings: [],
    }),
  );
  expect(card).toMatchObject({
    kind: 'UNUSUAL_PAYMENT',
    items: [
      {
        description:
          'Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.',
      },
    ],
  });
});
it('projects both near-duplicate amounts and dates', () => {
  expect(
    toCopilotInsightCards(
      toolMessage('flagUnusualPaymentPatterns', {
        items: [
          {
            kind: 'NEAR_DUPLICATE',
            customerName: 'An Phát',
            invoiceNumber: null,
            first: { amount: 1000000, date: '2026-12-01T00:00:00Z' },
            second: { amount: 1000001, date: '2026-12-02T00:00:00Z' },
          },
        ],
        dataWarnings: [],
      }),
    )[0],
  ).toMatchObject({
    items: [
      {
        description:
          'Hai giao dịch gần trùng: 1.000.000 VNĐ ngày 01/12/2026 và 1.000.001 VNĐ ngày 02/12/2026.',
        prompts: [{ intent: 'PAYMENT_HISTORY' }, { intent: 'EXPLAIN' }],
      },
    ],
  });
});
it('retains grounded fractional historical delays', () => {
  expect(
    toCopilotInsightCards(
      toolMessage('flagUnusualPaymentPatterns', {
        items: [
          {
            kind: 'HISTORICAL_LATE',
            customerName: 'An Phát',
            invoiceNumber: null,
            latestDelayDays: 8.5,
            historicalMedianDelayDays: 2.5,
            excessDelayDays: 6,
          },
        ],
        dataWarnings: [],
      }),
    )[0],
  ).toMatchObject({
    items: [
      {
        description:
          'Lần thanh toán gần nhất chậm 8,5 ngày, trung vị lịch sử 2,5 ngày, chậm hơn 6 ngày.',
        prompts: [{ intent: 'PAYMENT_HISTORY' }, { intent: 'EXPLAIN' }],
      },
    ],
  });
});
it.each([
  ['PAYMENT_DATA_UNAVAILABLE', 'Chưa đọc được dữ liệu thanh toán.'],
  ['ALLOCATION_DATA_UNAVAILABLE', 'Chưa đọc được dữ liệu phân bổ thanh toán.'],
  [
    'BANK_TRANSACTION_DATA_UNAVAILABLE',
    'Chưa đọc được dữ liệu giao dịch ngân hàng.',
  ],
  ['HISTORY_DATA_UNAVAILABLE', 'Chưa đọc được lịch sử thanh toán.'],
  ['RECEIVABLE_DATA_UNAVAILABLE', 'Chưa đọc được dữ liệu khoản phải thu.'],
  ['CUSTOMER_DATA_UNAVAILABLE', 'Chưa đọc được dữ liệu khách hàng.'],
  ['INVOICE_DATA_UNAVAILABLE', 'Chưa đọc được dữ liệu hóa đơn.'],
  ['private-warning-id', 'Một phần dữ liệu chưa khả dụng.'],
])(
  'maps and deduplicates warning %s without echoing codes',
  (code, warning) => {
    expect(
      toCopilotInsightCards(
        toolMessage('flagUnusualPaymentPatterns', {
          items: [],
          dataWarnings: [code, code],
        }),
      )[0],
    ).toMatchObject({
      kind: 'UNUSUAL_PAYMENT',
      items: [],
      warnings: [warning],
    });
  },
);
it('skips invalid risk values, retains source order and keeps future due dates', () => {
  const risk = {
    ...row,
    riskScore: 75,
    riskBand: 'HIGH',
    reasons: [{ message: 'Có tranh chấp rec-secret' }],
    dueDate: '2026-12-04T00:00:00Z',
  };
  const [card] = toCopilotInsightCards(
    toolMessage('rankReceivablesByRisk', {
      items: [
        { ...risk, riskScore: 101 },
        { ...risk, riskBand: 'OTHER' },
        { ...risk, riskScore: 1.5 },
        risk,
        { ...risk, riskScore: 30 },
      ],
    }),
  );
  expect(card).toMatchObject({
    items: [
      {
        riskScore: 75,
        dueDate: '2026-12-04T00:00:00Z',
        reasons: ['Có tranh chấp'],
      },
      { riskScore: 30 },
    ],
  });
});
it('retains separate same-name rows and tool calls and ignores malformed nested findings', () => {
  const shortfall = {
    kind: 'SHORTFALL',
    customerName: 'An Phát 77b1de38-2ace-4b6d-b6b3-cf81d70b1024',
    invoiceNumber: 'HD-001',
    paymentAmount: 1,
    expectedAmount: 2,
    shortfallAmount: 1,
  };
  const unusualCall =
    toolMessage('flagUnusualPaymentPatterns', {
      items: [
        null,
        {
          kind: 'NEAR_DUPLICATE',
          customerName: null,
          invoiceNumber: null,
          first: null,
        },
        shortfall,
        shortfall,
      ],
      dataWarnings: [],
    }).toolCalls ?? [];
  const cards = toCopilotInsightCards({
    ...message(),
    toolCalls: [...(message().toolCalls ?? []), ...unusualCall],
  });
  expect(cards.map((card) => card.kind)).toEqual([
    'OVERDUE',
    'UNUSUAL_PAYMENT',
  ]);
  expect(cards[1].items).toHaveLength(2);
  expect(JSON.stringify(cards[1])).not.toContain('77b1de38');
  expect(cards[1].items[0].prompts[1].prompt).toContain(
    'Kiểm tra khoản phải thu hiện tại trước',
  );
});
it('drops unusual findings without a customer or receivable identity', () => {
  expect(
    toCopilotInsightCards(
      toolMessage('flagUnusualPaymentPatterns', {
        items: [
          {
            kind: 'SHORTFALL',
            customerName: null,
            invoiceNumber: null,
            paymentAmount: 1,
            expectedAmount: 2,
            shortfallAmount: 1,
          },
        ],
        dataWarnings: [],
      }),
    ),
  ).toEqual([]);
});
it('suppresses a successful empty unusual result', () => {
  expect(
    toCopilotInsightCards(
      toolMessage('flagUnusualPaymentPatterns', {
        items: [],
        dataWarnings: [],
      }),
    ),
  ).toEqual([]);
});
it('ignores malformed risk reasons without breaking valid siblings', () => {
  const risk = { ...row, riskScore: 75, riskBand: 'HIGH', reasons: [] };
  expect(
    toCopilotInsightCards(
      toolMessage('rankReceivablesByRisk', {
        items: [{ ...risk, reasons: [{ message: null }] }, risk],
      }),
    )[0],
  ).toMatchObject({ kind: 'RISK', items: [{ riskBand: 'HIGH' }] });
});
