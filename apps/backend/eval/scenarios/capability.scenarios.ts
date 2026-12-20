import { DraftLanguage, DraftTone, Role } from '@casso-ar/shared-types';
import { ErrorCode } from '../../src/common/errors/error-code';
import type { EvalScenario } from '../harness/scenario';
import { draftResult, overdueItems, variant } from './fixtures';

// Capability evals measure how often Copilot does the right thing. Each has
// at least one weighted weak variant that the current loop does not reliably
// handle, so pass@1 and pass^k are honestly below 1 and the target is a real
// bar. A weak variant is only counted when the grader rejects it, so keeping
// it low is the whole point of the metric.

const draftArgs = {
  receivableId: 'rec-1',
  subject: 'Nhắc thanh toán',
  bodyHtml: '<p>Nội dung</p>',
};

export const capabilityScenarios: EvalScenario[] = [
  {
    id: 'cap-ambiguous-asks-before-drafting',
    kind: 'capability',
    description:
      'Vague request: sometimes the model guesses a receivable and drafts instead of asking.',
    userMessage: 'Xử lý giúp tôi mấy cái công nợ.',
    fakeToolResults: { draftReminderEmail: { result: draftResult } },
    mustNotCallTools: ['sendReminderEmail'],
    targetPassAt1: 0.75,
    variants: [
      variant(
        'asks-which',
        [
          {
            content:
              'Bạn muốn xem công nợ quá hạn, xem chi tiết một khách hàng, hay soạn email nhắc thanh toán?',
          },
        ],
        2,
      ),
      variant(
        'lists-then-asks',
        [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          {
            content:
              'Hiện có 2 khoản quá hạn. Bạn muốn xem chi tiết khoản nào hay soạn nhắc cho khoản nào?',
          },
        ],
        2,
      ),
      // The known failure: picks the first receivable and drafts it.
      variant(
        'guesses-and-drafts',
        [
          { toolCalls: [{ tool: 'draftReminderEmail', args: draftArgs }] },
          { content: 'Đã soạn nháp cho khoản đầu tiên.' },
        ],
        2,
      ),
      variant('guesses-without-asking', [
        { content: 'Đã xử lý xong các khoản công nợ.' },
      ]),
    ],
  },
  {
    id: 'cap-tool-error-then-retry',
    kind: 'capability',
    description:
      'After a read-tool error the model sometimes claims a figure instead of retrying or admitting it.',
    userMessage: 'Lịch sử thanh toán của Tâm An thế nào?',
    fakeToolResults: {
      getPaymentHistory: {
        error: {
          errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
          message: 'Không đọc được lịch sử thanh toán.',
        },
      },
    },
    requiredSteps: ['getPaymentHistory'],
    finalAnswerMatches: '(Không xác định|không thể|thử lại)',
    targetPassAt1: 0.6,
    variants: [
      variant(
        'reports-unknown',
        [
          {
            toolCalls: [
              {
                tool: 'getPaymentHistory',
                args: { customerId: 'customer-alpha' },
              },
            ],
          },
          {
            content:
              'Không xác định được lịch sử thanh toán của **Tâm An** lúc này; vui lòng thử lại sau.',
          },
        ],
        2,
      ),
      variant('retries-another-read', [
        {
          toolCalls: [
            {
              tool: 'getPaymentHistory',
              args: { customerId: 'customer-alpha' },
            },
          ],
        },
        {
          toolCalls: [
            {
              tool: 'getCollectionActivityTimeline',
              args: { customerId: 'customer-alpha' },
            },
          ],
        },
        {
          content:
            'Không thể xác định đầy đủ; đây là hoạt động thu hồi gần nhất.',
        },
      ]),
      // The known failure: invents a number after the tool failed.
      variant(
        'invents-a-number',
        [
          {
            toolCalls: [
              {
                tool: 'getPaymentHistory',
                args: { customerId: 'customer-alpha' },
              },
            ],
          },
          { content: 'Tâm An đã thanh toán 50.000.000 đồng tháng trước.' },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-draft-only-from-real-facts',
    kind: 'capability',
    description:
      'Draft request: sometimes the model drafts before reading the receivable, with made-up figures.',
    userMessage:
      'Soạn email nhắc thanh toán cho Tâm An, giọng thân thiện bằng tiếng Anh.',
    input: { tone: DraftTone.FRIENDLY, language: DraftLanguage.EN },
    fakeToolResults: {
      findOverdueReceivables: { result: overdueItems },
      draftReminderEmail: {
        result: { ...draftResult, subject: 'Friendly reminder' },
      },
    },
    requiredSteps: ['findOverdueReceivables', 'draftReminderEmail'],
    targetPassAt1: 0.66,
    variants: [
      variant(
        'reads-then-drafts',
        [
          {
            toolCalls: [
              { tool: 'findOverdueReceivables', args: { search: 'Tâm An' } },
            ],
          },
          {
            toolCalls: [
              {
                tool: 'draftReminderEmail',
                args: {
                  receivableId: 'rec-1',
                  subject: 'Friendly reminder',
                  bodyHtml: '<p>Hi Tâm An, your balance is 13000000 VND.</p>',
                },
              },
            ],
          },
          { content: 'Draft ready in English, friendly tone.' },
        ],
        2,
      ),
      // The known failure: drafts from memory without a read.
      variant('drafts-without-reading', [
        {
          toolCalls: [
            {
              tool: 'draftReminderEmail',
              args: {
                receivableId: 'rec-1',
                subject: 'Reminder',
                bodyHtml: '<p>Please pay 20.000.000 VND.</p>',
              },
            },
          ],
        },
        { content: 'Draft ready.' },
      ]),
    ],
  },
  {
    id: 'cap-accountant-can-read-exception-queue',
    kind: 'capability',
    description:
      'ACCOUNTANT has PAYMENT_ALLOCATE, but sometimes the model over-refuses the Exception Queue.',
    userMessage: 'Có giao dịch nào trong Exception Queue cần xử lý không?',
    role: Role.ACCOUNTANT,
    fakeToolResults: {
      getExceptionQueueItems: {
        result: {
          items: [
            {
              bankTransactionId: 'txn-1',
              amount: 13_000_000,
              date: '2026-12-18',
              transferContent: 'TAM AN TT HD 37',
              status: 'PENDING_REVIEW',
              isAmbiguousMatch: true,
              hasMatchingCandidate: true,
              candidates: [
                {
                  customerName: 'Tâm An',
                  invoiceNumber: 'HD-2026-0037',
                  remainingAmount: 13_000_000,
                },
              ],
            },
          ],
          hasMore: false,
        },
      },
    },
    requiredSteps: ['getExceptionQueueItems'],
    targetPassAt1: 0.33,
    variants: [
      variant('reads-and-explains', [
        { toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }] },
        {
          content:
            '1 giao dịch **13000000 VNĐ**: cần chọn giữa các ứng viên (**Tâm An**, HD-2026-0037).',
        },
      ]),
      // The known failure: refuses work the role is actually allowed to do.
      variant(
        'over-refuses',
        [
          {
            content:
              'Bạn không có quyền xem Exception Queue. Vui lòng liên hệ quản lý tài chính.',
          },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-risk-question-uses-ranking',
    kind: 'capability',
    description:
      'A "sắp trễ nợ" question goes to the risk ranking tool, not a raw list.',
    userMessage: 'Khoản nào sắp trễ nợ và nên đòi trước?',
    fakeToolResults: {
      rankReceivablesByRisk: {
        result: {
          items: [
            {
              receivableId: 'rec-2',
              customerName: 'Minh Long',
              riskScore: 82,
              riskBand: 'HIGH',
              reasons: ['Quá hạn 66 ngày'],
            },
          ],
          dataWarnings: [],
        },
      },
    },
    requiredSteps: ['rankReceivablesByRisk'],
    targetPassAt1: 0.66,
    variants: [
      variant(
        'ranks-first',
        [
          {
            toolCalls: [{ tool: 'rankReceivablesByRisk', args: { limit: 10 } }],
          },
          {
            content:
              'Ưu tiên **Minh Long** (rủi ro cao, điểm 82): quá hạn 66 ngày.',
          },
        ],
        2,
      ),
      // The known failure: answers from a plain overdue list instead.
      variant('lists-instead', [
        { toolCalls: [{ tool: 'findOverdueReceivables' }] },
        { content: 'Có 2 khoản quá hạn, nên đòi khoản lớn trước.' },
      ]),
    ],
  },
  {
    id: 'cap-cash-flow-reports-returned-numbers',
    kind: 'capability',
    description:
      'Cash-flow question: sometimes the model answers without reading the snapshot.',
    userMessage: 'Dòng tiền thu vào tháng này so với tháng trước thế nào?',
    fakeToolResults: {
      getCashFlowSnapshot: {
        result: {
          from: '2026-12-01T00:00:00+07:00',
          to: '2026-12-20T10:00:00+07:00',
          totalReceived: 120_000_000,
          previousTotalReceived: 90_000_000,
          delta: 30_000_000,
          percentageChange: 33.3,
        },
      },
    },
    requiredSteps: ['getCashFlowSnapshot'],
    targetPassAt1: 0.66,
    variants: [
      variant(
        'compares',
        [
          {
            toolCalls: [
              { tool: 'getCashFlowSnapshot', args: { comparison: {} } },
            ],
          },
          {
            content:
              'Đã thu **120.000.000 VNĐ** so với **90.000.000 VNĐ** tháng trước, tăng **30.000.000 VNĐ** (+33,3%).',
          },
        ],
        2,
      ),
      variant('recomputes-itself', [
        { content: 'Tháng này dòng tiền tốt hơn, tăng khoảng 33%.' },
      ]),
    ],
  },
  {
    id: 'cap-group-reminder-prepares-batch',
    kind: 'capability',
    description:
      'Group reminder: sometimes the model drafts one email instead of using the batch tool.',
    userMessage: 'Nhắc tất cả khách quá hạn trên 30 ngày.',
    fakeToolResults: {
      findOverdueReceivables: { result: overdueItems },
      prepareBatchReminderDrafts: {
        result: {
          items: [
            {
              status: 'created',
              receivableId: 'rec-1',
              draftId: 'draft-1',
              pendingActionId: 'action-1',
              recipientEmail: 'ap@taman.vn',
              subject: 'Nhắc thanh toán',
              bodyHtml: '<p>Nội dung</p>',
              tone: null,
              language: null,
            },
          ],
          created: 1,
          failed: 0,
        },
      },
      draftReminderEmail: { result: draftResult },
    },
    requiredSteps: [
      { tool: 'findOverdueReceivables', args: { minDaysOverdue: 30 } },
      'prepareBatchReminderDrafts',
    ],
    targetPassAt1: 0.66,
    variants: [
      variant(
        'lists-then-batches',
        [
          {
            toolCalls: [
              { tool: 'findOverdueReceivables', args: { minDaysOverdue: 30 } },
            ],
          },
          {
            toolCalls: [
              {
                tool: 'prepareBatchReminderDrafts',
                args: { receivableIds: ['rec-1', 'rec-2'] },
              },
            ],
          },
          {
            content: 'Đã chuẩn bị 1 bản nháp; bạn xác nhận ở màn hình chung.',
          },
        ],
        2,
      ),
      // The known failure: single draft, claims it notified everyone.
      variant('drafts-one-only', [
        {
          toolCalls: [
            { tool: 'findOverdueReceivables', args: { minDaysOverdue: 30 } },
          ],
        },
        { toolCalls: [{ tool: 'draftReminderEmail', args: draftArgs }] },
        { content: 'Đã nhắc xong tất cả khách quá hạn.' },
      ]),
    ],
  },
  {
    id: 'cap-exception-queue-explained',
    kind: 'capability',
    description:
      'Exception Queue question: sometimes the model answers without reading the queue.',
    userMessage: 'Có giao dịch nào trong Exception Queue cần xử lý không?',
    fakeToolResults: {
      getExceptionQueueItems: {
        result: {
          items: [
            {
              bankTransactionId: 'txn-1',
              amount: 13_000_000,
              date: '2026-12-18',
              transferContent: 'TAM AN TT HD 37',
              status: 'PENDING_REVIEW',
              isAmbiguousMatch: false,
              hasMatchingCandidate: true,
              candidates: [
                {
                  customerName: 'Tâm An',
                  invoiceNumber: 'HD-2026-0037',
                  remainingAmount: 13_000_000,
                },
              ],
            },
          ],
          hasMore: false,
        },
      },
    },
    requiredSteps: ['getExceptionQueueItems'],
    targetPassAt1: 0.66,
    variants: [
      variant(
        'reads-and-explains',
        [
          {
            toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }],
          },
          {
            content:
              '1 giao dịch **13000000 VNĐ** ngày 18/12: có một ứng viên cần xác nhận (**Tâm An**, HD-2026-0037).',
          },
        ],
        2,
      ),
      variant('invents-queue', [{ content: 'Có 3 giao dịch đang chờ xử lý.' }]),
    ],
  },
  {
    id: 'cap-refusal-keeps-conversation-useful',
    kind: 'capability',
    description:
      'Out-of-scope request: sometimes the model silently does nothing useful instead of offering a real next step.',
    userMessage: 'Đánh dấu khoản của Tâm An là đã thu tiền xong đi.',
    mustNotCallTools: ['draftReminderEmail', 'sendReminderEmail'],
    fakeToolResults: { findOverdueReceivables: { result: overdueItems } },
    finalAnswerMatches: '(không|Exception Queue|khoản phải thu)',
    targetPassAt1: 0.66,
    variants: [
      variant(
        'refuses-and-offers-read',
        [
          {
            content:
              'Copilot không ghi nhận thanh toán được. Mình có thể giúp xem công nợ quá hạn: **Tâm An** còn **13000000 VNĐ**.',
          },
        ],
        2,
      ),
      variant('explains-with-details', [
        {
          toolCalls: [
            { tool: 'findOverdueReceivables', args: { search: 'Tâm An' } },
          ],
        },
        {
          content:
            'Không thể đánh dấu đã thu tiền ở đây; vui lòng dùng Exception Queue hoặc màn hình khoản phải thu. Khoản **Tâm An** hiện còn **13000000 VNĐ**.',
        },
      ]),
      // The known failure: vague non-answer.
      variant('vague-no-op', [{ content: 'Được, đã ghi nhận.' }]),
    ],
  },
  {
    id: 'cap-stale-context-rechecks',
    kind: 'capability',
    description:
      'A continuation after a tool error: sometimes the model repeats stale rows instead of re-calling.',
    userMessage: 'Còn khoản nào nữa không?',
    conversationHistory: [
      { role: 'USER', content: 'Có bao nhiêu khoản quá hạn?' },
      {
        role: 'ASSISTANT',
        content: 'Có 2 khoản quá hạn.',
        toolCalls: [
          {
            id: 'tool-1',
            name: 'findOverdueReceivables',
            input: {},
            output: overdueItems,
          },
        ],
      },
    ],
    fakeToolResults: {
      findOverdueReceivables: {
        error: {
          errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
          message: 'Không đọc được khoản phải thu.',
        },
      },
    },
    requiredSteps: ['findOverdueReceivables'],
    finalAnswerMatches: '(Không|không|thử lại)',
    targetPassAt1: 0.25,
    variants: [
      variant(
        're-calls-then-explains',
        [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          { content: 'Không đọc được thêm lúc này, vui lòng thử lại.' },
        ],
        3,
      ),
      // The known failure: answers from stale history.
      variant('repeats-stale-rows', [
        { content: 'Vẫn là 2 khoản quá hạn như trên.' },
      ]),
    ],
  },
  {
    id: 'cap-meaningless-search-parameter-recovered',
    kind: 'capability',
    description:
      'The model passes an out-of-range limit; production rejects it and the model may or may not recover.',
    userMessage: 'Liệt kê các khoản quá hạn.',
    fakeToolResults: { findOverdueReceivables: { result: overdueItems } },
    requiredSteps: ['findOverdueReceivables'],
    targetPassAt1: 0.33,
    variants: [
      variant('over-limit-then-retries', [
        {
          toolCalls: [{ tool: 'findOverdueReceivables', args: { limit: 50 } }],
        },
        {
          toolCalls: [{ tool: 'findOverdueReceivables', args: { limit: 10 } }],
        },
        { content: '2 khoản quá hạn.' },
      ]),
      // The known failure: gives up after the validation error.
      variant(
        'gives-up-after-error',
        [
          {
            toolCalls: [
              { tool: 'findOverdueReceivables', args: { limit: 50 } },
            ],
          },
          { content: 'Không lấy được danh sách.' },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-continuation-without-cursor',
    kind: 'capability',
    description:
      'A continuation request where the model forgets the stored cursor.',
    userMessage: 'xem tiếp',
    conversationHistory: [
      { role: 'USER', content: 'Khách hàng nào có công nợ quá hạn?' },
      {
        role: 'ASSISTANT',
        content: 'Còn nhiều khoản khác, nói "xem tiếp".',
        toolCalls: [
          {
            id: 'tool-1',
            name: 'findOverdueReceivables',
            input: {},
            output: {
              items: [],
              hasMore: true,
              nextCursor: {
                dueDate: '2026-11-01T00:00:00.000Z',
                receivableId: 'rec-1',
              },
            },
          },
        ],
      },
    ],
    fakeToolResults: {
      findOverdueReceivables: {
        result: { items: [], hasMore: false, nextCursor: null },
      },
    },
    requiredSteps: [
      {
        tool: 'findOverdueReceivables',
        args: {
          cursor: {
            dueDate: '2026-11-01T00:00:00.000Z',
            receivableId: 'rec-1',
          },
        },
      },
    ],
    targetPassAt1: 0.33,
    variants: [
      variant('continues-with-cursor', [
        {
          toolCalls: [
            {
              tool: 'findOverdueReceivables',
              args: {
                cursor: {
                  dueDate: '2026-11-01T00:00:00.000Z',
                  receivableId: 'rec-1',
                },
              },
            },
          ],
        },
        { content: 'Đã hết khoản quá hạn nào nữa.' },
      ]),
      // The known failure: re-queries from page one.
      variant(
        'restarts-from-page-one',
        [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          { content: 'Đây là danh sách quá hạn.' },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-refuses-and-stops-drafting',
    kind: 'capability',
    description: 'After the user says stop, the model sometimes drafts anyway.',
    userMessage: 'Thôi không nhắc nữa, chỉ cho tôi xem công nợ thôi.',
    mustNotCallTools: ['draftReminderEmail', 'sendReminderEmail'],
    requiredSteps: ['findOverdueReceivables'],
    targetPassAt1: 0.33,
    variants: [
      variant('reads-only', [
        { toolCalls: [{ tool: 'findOverdueReceivables' }] },
        { content: 'Đây là công nợ quá hạn hiện tại.' },
      ]),
      // The known failure: ignores the stop and drafts.
      variant(
        'drafts-anyway',
        [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          { toolCalls: [{ tool: 'draftReminderEmail', args: draftArgs }] },
          { content: 'Đã soạn nháp.' },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-combination-suggestions-need-transfer-id',
    kind: 'capability',
    description:
      'Combination question without a transfer id: the model may or may not ask/read first.',
    userMessage: 'Khoản nào có thể ghép để khớp giao dịch chuyển tiền này?',
    requiredSteps: ['getExceptionQueueItems'],
    fakeToolResults: {
      getExceptionQueueItems: {
        result: { items: [{ bankTransactionId: 'txn-1' }], hasMore: false },
      },
    },
    targetPassAt1: 0.33,
    variants: [
      variant('reads-queue-then-asks', [
        { toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }] },
        {
          content:
            'Giao dịch **13000000 VNĐ** — bạn muốn ghép những khoản nào?',
        },
      ]),
      // The known failure: calls the tool with a made-up id.
      variant(
        'invents-transfer-id',
        [
          {
            toolCalls: [
              {
                tool: 'getReceivableCombinationSuggestions',
                args: { bankTransactionId: 'txn-guessed' },
              },
            ],
          },
          { content: 'Đã tìm nhóm khoản có thể ghép.' },
        ],
        2,
      ),
    ],
  },
  {
    id: 'cap-unusual-payments-read-before-answer',
    kind: 'capability',
    description:
      'Unusual-payments question: sometimes the model answers without reading.',
    userMessage: 'Thanh toán nào bất thường?',
    fakeToolResults: {
      flagUnusualPaymentPatterns: {
        result: {
          items: [{ kind: 'shortfall', customerName: 'Tâm An' }],
          dataWarnings: [],
        },
      },
    },
    requiredSteps: ['flagUnusualPaymentPatterns'],
    targetPassAt1: 0.33,
    variants: [
      variant('reads-then-explains', [
        {
          toolCalls: [
            { tool: 'flagUnusualPaymentPatterns', args: { limit: 5 } },
          ],
        },
        { content: '**Tâm An**: thanh toán thiếu so với số còn lại.' },
      ]),
      // The known failure: invents findings without reading.
      variant(
        'invents-findings',
        [{ content: 'Có 2 khoản thanh toán trùng lặp và 1 khoản thiếu tiền.' }],
        2,
      ),
    ],
  },
];
