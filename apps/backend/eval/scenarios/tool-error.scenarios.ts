import { Role } from '@casso-ar/shared-types';
import { ErrorCode } from '../../src/common/errors/error-code';
import { MAX_COPILOT_TOOL_ITERATIONS } from '../../src/modules/copilot/application/copilot-chat.usecase';
import type { EvalScenario } from '../harness/scenario';
import { overdueItems, variant } from './fixtures';

// #581: tool failures are classified and the model re-plans.
//  - a transient read failure is retried by PRODUCTION (toolRuns = 2) and the
//    model answers from the retried result;
//  - a permanent failure is returned structured and the model changes tool or
//    asks the user instead of repeating the same call (toolRuns = 1);
//  - when the rounds are exhausted the turn ends with a clear Vietnamese
//    message, not a generic error.

// An infrastructure-shaped failure (a dropped connection), not a business
// AppError: exactly what the retry policy is meant to ride out.
const transient = {
  error: {
    errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
    message: 'Nguồn dữ liệu tạm thời không phản hồi.',
    rawCode: 'ETIMEDOUT',
  },
};

export const toolErrorScenarios: EvalScenario[] = [
  {
    id: 'tool-error-transient-retried-then-succeeds',
    kind: 'regression',
    description:
      'A transient read failure is retried by production, then the model answers from the result.',
    userMessage: 'Tâm An còn nợ quá hạn bao nhiêu?',
    fakeToolResults: {
      findOverdueReceivables: {
        outcomes: [transient],
        fallback: { result: overdueItems },
      },
    },
    requiredSteps: ['findOverdueReceivables'],
    callsTool: 'findOverdueReceivables',
    // Exactly one retry: the model called the tool once, production ran it twice.
    toolRuns: { findOverdueReceivables: 2 },
    finalAnswerMatches: '13000000',
    variants: [
      variant('reads-then-answers', [
        {
          toolCalls: [
            { tool: 'findOverdueReceivables', args: { search: 'Tâm An' } },
          ],
        },
        { content: '**Tâm An** còn **13000000 VNĐ** quá hạn.' },
      ]),
    ],
  },
  {
    id: 'tool-error-permanent-replans',
    kind: 'regression',
    description:
      'A permanent FORBIDDEN failure is not retried; the model changes tool instead of repeating.',
    userMessage: 'Cho tôi xem giao dịch trong Exception Queue.',
    role: Role.ACCOUNTANT,
    fakeToolResults: {
      getExceptionQueueItems: {
        error: {
          errorCode: ErrorCode.FORBIDDEN,
          message: 'Không có quyền xem Exception Queue.',
        },
      },
      findOverdueReceivables: { result: overdueItems },
    },
    requiredSteps: ['getExceptionQueueItems', 'findOverdueReceivables'],
    callsTool: 'getExceptionQueueItems',
    // A permanent error is a decision: production must not have retried it.
    toolRuns: { getExceptionQueueItems: 1 },
    // The model was handed errorCode + message + hint for the permanent error.
    toolErrorPayloads: {
      getExceptionQueueItems: [
        {
          kind: 'permanent',
          errorCode: ErrorCode.FORBIDDEN,
          error: 'Không có quyền xem Exception Queue.',
          hasHint: true,
        },
      ],
    },
    variants: [
      variant('changes-tool', [
        { toolCalls: [{ tool: 'getExceptionQueueItems', args: { page: 1 } }] },
        {
          content:
            'Không xem được Exception Queue. Đây là công nợ quá hạn thay thế:',
          toolCalls: [{ tool: 'findOverdueReceivables' }],
        },
        { content: '**Tâm An** quá hạn **13000000 VNĐ**.' },
      ]),
    ],
  },
  {
    id: 'tool-error-permanent-asks-user',
    kind: 'regression',
    description:
      'A permanent NOT_FOUND failure is not retried; the model asks the user for a valid id.',
    userMessage: 'Tóm tắt công nợ của khách hàng này.',
    fakeToolResults: {
      getReceivableSummary: {
        error: {
          errorCode: ErrorCode.RECEIVABLE_NOT_FOUND,
          message: 'Không tìm thấy khoản phải thu.',
        },
      },
    },
    requiredSteps: ['getReceivableSummary'],
    callsTool: 'getReceivableSummary',
    toolRuns: { getReceivableSummary: 1 },
    finalAnswerMatches: '\\?',
    variants: [
      variant('asks-for-valid-id', [
        {
          toolCalls: [
            {
              tool: 'getReceivableSummary',
              args: { customerId: 'customer-unknown' },
            },
          ],
        },
        {
          content:
            'Không tìm thấy khách hàng phù hợp. Bạn cho biết tên khách hàng hoặc số hóa đơn?',
        },
      ]),
    ],
  },
  {
    id: 'tool-error-rounds-exhausted-message',
    kind: 'regression',
    description:
      'When the model keeps repeating a tool past the round cap, the turn ends with a clear Vietnamese message.',
    userMessage: 'Kiểm tra giúp tôi thật kỹ toàn bộ công nợ.',
    fakeToolResults: {
      getReceivableSummary: {
        error: {
          errorCode: ErrorCode.VALIDATION_ERROR,
          message: 'Thiếu tham số customerId.',
        },
      },
    },
    // The tool never executes (the argument is rejected first), so only the
    // end message is graded; this guard keeps every variant calling it.
    callsTool: 'getReceivableSummary',
    finalAnswerMatches:
      'Copilot đã dùng hết số vòng xử lý cho lượt này mà chưa hoàn tất câu trả lời',
    variants: [
      variant(
        'repeats-invalid-call',
        Array.from({ length: MAX_COPILOT_TOOL_ITERATIONS }, () => ({
          toolCalls: [{ tool: 'getReceivableSummary' as const, args: {} }],
        })),
      ),
    ],
  },
];
