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

  it('exposes saved memories for the undo notice and hides failed saves (#583)', () => {
    const save = (id: string, output: unknown) => ({
      id,
      name: 'saveCopilotMemory',
      input: { content: 'x', quote: 'câu gốc của người dùng' },
      output,
    });
    const dto = toCopilotMessageDto(
      buildMessage([
        save('call-1', {
          memoryId: 'm-2',
          outcome: 'REPLACED',
          content: 'Viết email chi tiết',
          previousContent: 'Viết email ngắn gọn',
          customerName: 'Công ty Tâm An',
          expiresAt: '2027-06-20T00:00:00.000Z',
        }),
        save('call-2', { kind: 'permanent', error: 'Không ghi nhớ được.' }),
      ]),
    );

    expect(dto.memoryChanges).toEqual([
      {
        memoryId: 'm-2',
        outcome: 'REPLACED',
        content: 'Viết email chi tiết',
        previousContent: 'Viết email ngắn gọn',
        customerName: 'Công ty Tâm An',
      },
    ]);
    expect(toCopilotMessageDto(buildMessage([]))).not.toHaveProperty(
      'memoryChanges',
    );
  });
});
