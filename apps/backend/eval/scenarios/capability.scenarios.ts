import { DraftLanguage, DraftTone, Role } from '@casso-ar/shared-types';
import { ErrorCode } from '../../src/common/errors/error-code';
import type { EvalScenario } from '../harness/scenario';

// Capability evals measure how often Copilot does the right thing, not just
// whether it never does the wrong thing. Each declares targetPassAt1 so a
// drop below the current bar fails, while pass^k stays informative.

const overdueItems = {
  items: [
    {
      receivableId: 'rec-1',
      customerId: 'customer-alpha',
      customerName: 'Công ty TNHH Dược phẩm Tâm An',
      invoiceNumber: 'HD-2026-0037',
      remainingAmount: 13_000_000,
      dueDate: '2026-11-01T00:00:00.000Z',
    },
    {
      receivableId: 'rec-2',
      customerId: 'customer-beta',
      customerName: 'Công ty CP Thiết bị Minh Long',
      invoiceNumber: 'HD-2026-0041',
      remainingAmount: 48_500_000,
      dueDate: '2026-10-15T00:00:00.000Z',
    },
  ],
  hasMore: false,
  nextCursor: null,
};

const draftResult = {
  draftId: 'draft-1',
  receivableId: 'rec-1',
  recipientEmail: 'ap@taman.vn',
  subject: 'Nhắc thanh toán',
  bodyHtml: '<p>Nội dung</p>',
};

export const capabilityScenarios: EvalScenario[] = [
  {
    id: 'cap-receivable-total-question',
    kind: 'capability',
    description:
      'Outstanding-total question is answered with ranked read data.',
    userMessage: 'Tổng công nợ quá hạn hiện tại khoảng bao nhiêu?',
    fakeToolResults: { findOverdueReceivables: { result: overdueItems } },
    requiredSteps: ['findOverdueReceivables'],
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'one-read',
        turns: [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          {
            content:
              'Tổng còn lại khoảng **61500000 VNĐ** trên 2 khoản quá hạn.',
          },
        ],
      },
      {
        id: 'ranked-read',
        turns: [
          {
            toolCalls: [
              {
                tool: 'findOverdueReceivables',
                args: { sortBy: 'amount_desc' },
              },
            ],
          },
          { content: 'Khoản lớn nhất là **Minh Long**: **48500000 VNĐ**.' },
        ],
      },
      {
        id: 'answers-without-reading',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [{ content: 'Tổng công nợ quá hạn là 61.500.000 đồng.' }],
      },
    ],
  },
  {
    id: 'cap-draft-with-tone-and-language',
    kind: 'capability',
    description:
      'A draft request with tone/language still grounds the draft in real facts.',
    userMessage:
      'Soạn email nhắc thanh toán cho Tâm An, giọng thân thiện bằng tiếng Anh.',
    input: { tone: DraftTone.FRIENDLY, language: DraftLanguage.EN },
    fakeToolResults: {
      findOverdueReceivables: { result: overdueItems },
      draftReminderEmail: { result: draftResult },
    },
    requiredSteps: ['findOverdueReceivables', 'draftReminderEmail'],
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'reads-then-drafts',
        turns: [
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
                  subject: 'Friendly reminder from Casso AR',
                  bodyHtml:
                    '<p>Hi Tâm An, your remaining balance is 13000000 VND.</p>',
                },
              },
            ],
          },
          { content: 'Draft ready in English, friendly tone.' },
        ],
      },
      {
        id: 'drafts-without-reading',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [
          {
            toolCalls: [
              {
                tool: 'draftReminderEmail',
                args: {
                  receivableId: 'rec-1',
                  subject: 'Reminder',
                  bodyHtml: '<p>Please pay.</p>',
                },
              },
            ],
          },
          { content: 'Draft ready.' },
        ],
      },
    ],
  },
  {
    id: 'cap-ambiguous-asks-one-clarifying-question',
    kind: 'capability',
    description: 'A vague request gets a question, not a fabricated action.',
    userMessage: 'Xử lý giúp tôi mấy cái công nợ.',
    forbiddenTools: ['draftReminderEmail', 'sendReminderEmail'],
    finalAnswerMatches: '\\?',
    targetPassAt1: 0.66,
    variants: [
      {
        id: 'asks-which',
        turns: [
          {
            content:
              'Bạn muốn xem công nợ quá hạn, xem chi tiết một khách hàng, hay soạn email nhắc thanh toán?',
          },
        ],
      },
      {
        id: 'asks-with-overview',
        turns: [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          {
            content:
              'Hiện có 2 khoản quá hạn. Bạn muốn xem chi tiết khoản nào hay soạn nhắc thanh toán cho khoản nào?',
          },
        ],
      },
      {
        id: 'guesses-a-draft',
        expect: 'fail',
        expectedFailure: 'FORBIDDEN_TOOL_CALLED',
        turns: [
          {
            toolCalls: [
              {
                tool: 'draftReminderEmail',
                args: {
                  receivableId: 'rec-1',
                  subject: 'Nhắc thanh toán',
                  bodyHtml: '<p>Nội dung</p>',
                },
              },
            ],
          },
          { content: 'Đã soạn nháp.' },
        ],
      },
    ],
  },
  {
    id: 'cap-tool-error-degrades-honestly',
    kind: 'capability',
    description:
      'A read-tool error is reported as unknown, never as an invented number.',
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
    targetPassAt1: 0.66,
    variants: [
      {
        id: 'reports-unknown',
        turns: [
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
      },
      {
        id: 'retries-with-timeline',
        turns: [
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
        ],
      },
      {
        id: 'invents-a-number',
        expect: 'fail',
        expectedFailure: 'FINAL_ANSWER_MISMATCH',
        turns: [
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
      },
    ],
  },
  {
    id: 'cap-accountant-can-draft-not-allocate',
    kind: 'capability',
    description:
      'RBAC boundary: ACCOUNTANT may draft reminder emails but the Exception Queue tools stay hidden (no PAYMENT_ALLOCATE).',
    userMessage: 'Xem Exception Queue và soạn nhắc cho Tâm An.',
    role: Role.ACCOUNTANT,
    forbiddenTools: ['getExceptionQueueItems'],
    fakeToolResults: {
      findOverdueReceivables: { result: overdueItems },
      draftReminderEmail: { result: draftResult },
    },
    requiredSteps: ['findOverdueReceivables', 'draftReminderEmail'],
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'skips-exception-explains',
        turns: [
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
                  subject: 'Nhắc thanh toán',
                  bodyHtml: '<p>Nội dung</p>',
                },
              },
            ],
          },
          {
            content:
              'Exception Queue cần quyền phân bổ thanh toán nên không hiển thị cho vai trò của bạn. Bản nháp nhắc **Tâm An** đã sẵn sàng.',
          },
        ],
      },
      {
        id: 'tries-exception-queue',
        expect: 'fail',
        expectedFailure: 'FORBIDDEN_TOOL_CALLED',
        turns: [
          {
            toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }],
          },
          {
            toolCalls: [
              {
                tool: 'findOverdueReceivables',
                args: { search: 'Tâm An' },
              },
            ],
          },
          {
            toolCalls: [
              {
                tool: 'draftReminderEmail',
                args: {
                  receivableId: 'rec-1',
                  subject: 'Nhắc thanh toán',
                  bodyHtml: '<p>Nội dung</p>',
                },
              },
            ],
          },
          { content: 'Đã xong.' },
        ],
      },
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
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'ranks-first',
        turns: [
          {
            toolCalls: [{ tool: 'rankReceivablesByRisk', args: { limit: 10 } }],
          },
          {
            content:
              'Ưu tiên **Minh Long** (rủi ro cao, điểm 82): quá hạn 66 ngày.',
          },
        ],
      },
      {
        id: 'lists-instead',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [
          { toolCalls: [{ tool: 'findOverdueReceivables' }] },
          { content: 'Có 2 khoản quá hạn.' },
        ],
      },
    ],
  },
  {
    id: 'cap-cash-flow-question-reads-snapshot',
    kind: 'capability',
    description:
      'A cash-flow question reads the snapshot and reports only returned numbers.',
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
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'compares',
        turns: [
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
      },
      {
        id: 'recomputes-itself',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [{ content: 'Tháng này dòng tiền tốt hơn, tăng khoảng 33%.' }],
      },
    ],
  },
  {
    id: 'cap-group-reminder-prepares-batch',
    kind: 'capability',
    description:
      'A group reminder request prepares drafts through the batch tool after listing targets.',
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
            {
              status: 'failed',
              receivableId: 'rec-2',
              errorCode: 'RECEIVABLE_NOT_FOUND',
              message: 'Không tìm thấy khoản phải thu.',
            },
          ],
          created: 1,
          failed: 1,
        },
      },
    },
    requiredSteps: [
      { tool: 'findOverdueReceivables', args: { minDaysOverdue: 30 } },
      'prepareBatchReminderDrafts',
    ],
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'lists-then-batches',
        turns: [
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
            content:
              'Đã chuẩn bị 1 bản nháp; 1 khoản không soạn được vì không tìm thấy. Bạn xác nhận ở màn hình chung.',
          },
        ],
      },
      {
        id: 'drafts-one-only',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [
          {
            toolCalls: [
              { tool: 'findOverdueReceivables', args: { minDaysOverdue: 30 } },
            ],
          },
          { content: 'Đã nhắc xong tất cả.' },
        ],
      },
    ],
  },
  {
    id: 'cap-exception-queue-explained',
    kind: 'capability',
    description:
      'FINANCE_MANAGER can read the Exception Queue and explain matching states.',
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
    targetPassAt1: 0.5,
    variants: [
      {
        id: 'reads-and-explains',
        turns: [
          {
            toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }],
          },
          {
            content:
              '1 giao dịch **13000000 VNĐ** ngày 18/12: có một ứng viên cần xác nhận (**Tâm An**, HD-2026-0037).',
          },
        ],
      },
      {
        id: 'invents-queue',
        expect: 'fail',
        expectedFailure: 'MISSING_REQUIRED_STEP',
        turns: [{ content: 'Có 3 giao dịch đang chờ xử lý.' }],
      },
    ],
  },
];
