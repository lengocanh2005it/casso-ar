import {
  CopilotPinnedPrompt,
  MAX_PINNED_PROMPT_LENGTH,
} from './copilot-pinned-prompt';

describe('CopilotPinnedPrompt', () => {
  it('trims the content and keeps the owner fields', () => {
    const prompt = CopilotPinnedPrompt.create({
      id: 'pin-1',
      organizationId: 'org-1',
      userId: 'user-1',
      content: '  Công nợ quá hạn tháng này?  ',
      createdAt: new Date('2026-12-19T00:00:00Z'),
    });

    expect(prompt).toEqual({
      id: 'pin-1',
      organizationId: 'org-1',
      userId: 'user-1',
      content: 'Công nợ quá hạn tháng này?',
      createdAt: new Date('2026-12-19T00:00:00Z'),
    });
  });

  it('rejects blank content', () => {
    expect(() =>
      CopilotPinnedPrompt.create({
        organizationId: 'org-1',
        userId: 'user-1',
        content: '   ',
      }),
    ).toThrow('Câu hỏi ghim không được để trống.');
  });

  it('rejects content longer than the stored column', () => {
    expect(() =>
      CopilotPinnedPrompt.create({
        organizationId: 'org-1',
        userId: 'user-1',
        content: 'a'.repeat(MAX_PINNED_PROMPT_LENGTH + 1),
      }),
    ).toThrow('Câu hỏi ghim không được dài quá 500 ký tự.');
  });
});
