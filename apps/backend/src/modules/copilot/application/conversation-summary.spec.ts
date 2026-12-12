import type {
  ConversationSummaryData,
  CopilotMessageRecord,
} from './conversation-repository.port';
import {
  renderConversationSummaryBlock,
  renderPendingActionBlock,
  sanitizeSummaryText,
  selectSummaryChunk,
} from './conversation-summary';
import type { CopilotPendingAction } from './pending-action-repository.port';

describe('sanitizeSummaryText (#542 review fix)', () => {
  it('never cuts a token or amount in half', () => {
    expect(sanitizeSummaryText('abc 5000000xyz', 10)).toBe('abc');
  });
});

describe('renderConversationSummaryBlock over-cap priority (#542 review fix)', () => {
  it('keeps referenced and newest facts, drops the oldest fact and conclusions first', () => {
    const facts = Array.from({ length: 25 }, (_, index) => ({
      key: `entity:e${index}`,
      text: `entity e${index} amount=${1000 + index} ${'x'.repeat(260)}`,
    }));
    const summary: ConversationSummaryData = {
      version: 1,
      goal: 'mục tiêu',
      conclusions: [`kết luận bị bỏ khi quá cap ${'y '.repeat(140)}`],
      openItems: ['việc treo cho e24'],
      facts,
      toolCalls: [],
    };

    const block = renderConversationSummaryBlock(summary);

    expect(block.length).toBeLessThanOrEqual(6000);
    expect(block).toContain('amount=1024');
    expect(block).toContain('việc treo cho e24');
    expect(block).not.toContain('amount=1000');
    expect(block).not.toContain('kết luận bị bỏ khi quá cap');
  });
});

describe('renderPendingActionBlock expiry (#542 review fix)', () => {
  it('renders a time-expired pending action as expired, not awaiting confirmation', () => {
    const pending: CopilotPendingAction = {
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      status: 'PENDING',
      createdAt: new Date('2026-12-11T00:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null,
    };

    const block = renderPendingActionBlock(
      pending,
      null,
      new Date('2026-12-11T01:00:00Z'),
    );

    expect(block).toContain('EXPIRED');
    expect(block).not.toContain('Đang chờ xác nhận');
  });
});

describe('guided event context boundary (#549)', () => {
  it('excludes guided events from summary chunks', () => {
    const guided: CopilotMessageRecord = {
      id: 'guided-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      role: 'GUIDED',
      content: 'Đã chọn khách hàng.',
      toolCalls: null,
      guidedEvent: {
        flowId: 'flow-1',
        step: 'CUSTOMER_SELECTED',
        status: 'COMPLETED',
        customerId: 'customer-1',
      },
      createdAt: new Date('2026-12-12T00:00:00Z'),
    };
    const assistant: CopilotMessageRecord = {
      id: 'assistant-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      role: 'ASSISTANT',
      content: 'Đã xem xong.',
      toolCalls: null,
      createdAt: new Date('2026-12-12T00:01:00Z'),
    };

    expect(selectSummaryChunk([guided, assistant])).toEqual([assistant]);
  });
});
