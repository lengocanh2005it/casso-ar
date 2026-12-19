import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import type { CopilotMessageRecord } from '../../application/conversation-repository.port';
import { toCopilotMessageDto } from './copilot-response.dto';

describe('Copilot guided event response', () => {
  it('redacts private guided identifiers while preserving business facts', () => {
    const message: CopilotMessageRecord = {
      id: 'message-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      role: 'GUIDED',
      content: 'Đã chọn Công ty Alpha.',
      toolCalls: null,
      guidedEvent: {
        flowId: 'flow-private',
        step: 'CUSTOMER_SELECTED',
        status: 'COMPLETED',
        customerId: 'customer-private',
        receivableId: 'receivable-private',
        draftId: 'draft-private',
        customerName: 'Công ty Alpha',
        invoiceNumber: 'HD-9',
        remainingAmount: 7_000_000,
        dueDate: '2026-12-20',
        tone: DraftTone.FIRM,
        language: DraftLanguage.VI,
        reason: null,
      },
      createdAt: new Date('2026-12-12T01:00:00.000Z'),
    };

    const dto = toCopilotMessageDto(message);

    expect(dto).toEqual({
      id: 'message-1',
      role: 'GUIDED',
      content: 'Đã chọn Công ty Alpha.',
      createdAt: '2026-12-12T01:00:00.000Z',
      isPartial: false,
      drafts: [],
      insightCards: [],
      suggestions: [],
      references: [],
      guidedEvent: {
        step: 'CUSTOMER_SELECTED',
        status: 'COMPLETED',
        customerName: 'Công ty Alpha',
        invoiceNumber: 'HD-9',
        remainingAmount: 7_000_000,
        dueDate: '2026-12-20',
        tone: DraftTone.FIRM,
        language: DraftLanguage.VI,
        reason: null,
      },
    });
    expect(JSON.stringify(dto)).not.toContain('private');
  });
});
