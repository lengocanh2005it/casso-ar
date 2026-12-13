import { toCopilotMessageDto } from './copilot-response.dto';

function buildMessage(toolCalls: unknown[]) {
  return {
    id: 'message-1',
    role: 'ASSISTANT',
    content: 'Đã soạn nháp.',
    createdAt: new Date('2026-12-13T10:00:00Z'),
    isPartial: false,
    toolCalls,
  } as never;
}

describe('toCopilotMessageDto', () => {
  it('surfaces created batch drafts from prepareBatchReminderDrafts output (#548)', () => {
    const created = {
      status: 'created',
      receivableId: 'rec-1',
      draftId: 'draft-1',
      pendingActionId: 'action-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Nhắc thanh toán hóa đơn HD-001',
      bodyHtml: '<p>Kính gửi ABC Company</p>',
      tone: null,
      language: null,
    };
    const failed = {
      status: 'failed',
      receivableId: 'rec-2',
      errorCode: 'CONFLICT',
      message: 'Khách hàng chưa có email hợp lệ.',
    };
    const dto = toCopilotMessageDto(
      buildMessage([
        {
          id: 'call-1',
          name: 'prepareBatchReminderDrafts',
          input: { receivableIds: ['rec-1', 'rec-2'] },
          output: { items: [created, failed] },
        },
      ]),
    );

    expect(dto.drafts).toEqual([
      expect.objectContaining({
        draftId: 'draft-1',
        receivableId: 'rec-1',
        recipientEmail: 'ap@abc.vn',
        subject: 'Nhắc thanh toán hóa đơn HD-001',
      }),
    ]);
  });
});
