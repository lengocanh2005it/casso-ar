import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { RegenerateCopilotDraftUseCase } from './regenerate-copilot-draft.usecase';

function buildDeps(overrides: Record<string, unknown> = {}) {
  const draft = {
    id: 'draft-1',
    organizationId: 'org-1',
    userId: 'user-1',
    receivableId: 'rec-1',
    recipientEmail: 'alpha@example.com',
    subject: 'Nhắc thanh toán HD-9',
    bodyHtml: '<p>Nhắc nợ cũ.</p>',
    tone: DraftTone.POLITE,
    language: DraftLanguage.VI,
    createdAt: new Date('2026-12-11T00:00:00Z'),
  };
  const deps = {
    draftRepo: {
      findById: jest.fn().mockResolvedValue(draft),
      save: jest.fn(),
    },
    pendingActionRepo: {
      findLatestForDraftIds: jest.fn().mockResolvedValue(new Map()),
    },
    receivableRepo: {
      findById: jest.fn().mockResolvedValue({
        id: 'rec-1',
        organizationId: 'org-1',
        customerId: 'cust-1',
        invoiceId: 'inv-1',
        originalAmount: 10000000,
        paidAmount: 3000000,
        remainingAmount: 7000000,
        dueDate: new Date('2026-12-20T00:00:00Z'),
      }),
    },
    customerRepo: {
      findById: jest.fn().mockResolvedValue({
        id: 'cust-1',
        organizationId: 'org-1',
        name: 'Công ty Alpha',
        email: 'alpha@example.com',
      }),
    },
    invoiceRepo: {
      findById: jest.fn().mockResolvedValue({
        id: 'inv-1',
        organizationId: 'org-1',
        invoiceNumber: 'HD-9',
      }),
    },
    aiProvider: { createChatCompletion: jest.fn() },
    usageLogRepo: { log: jest.fn() },
    planLimitService: {
      enforceCopilotDraftRegenerationLimit: jest.fn(),
    },
    tenantContext: {
      getCurrentUser: jest.fn().mockReturnValue({
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER,
      }),
    },
    dataSource: {
      transaction: jest.fn().mockImplementation((callback) => callback({})),
    },
    ...overrides,
  };

  const useCase = new RegenerateCopilotDraftUseCase(
    deps.draftRepo as any,
    deps.pendingActionRepo as any,
    deps.receivableRepo as any,
    deps.customerRepo as any,
    deps.invoiceRepo as any,
    deps.aiProvider as any,
    deps.usageLogRepo as any,
    deps.planLimitService as any,
    deps.tenantContext as any,
    deps.dataSource as any,
  );
  return { ...deps, deps, useCase, draft };
}

function mockSummaryAnswer(
  aiProvider: { createChatCompletion: jest.Mock },
  bodyHtml: string,
  subject = 'Reminder: invoice HD-9 due 20/12/2026',
) {
  aiProvider.createChatCompletion.mockImplementation(
    async (_messages: unknown, tools: Array<{ name: string }>) => {
      if (tools?.[0]?.name === 'recordRegeneratedDraft') {
        return {
          content: null,
          toolCalls: [
            {
              id: 'regen-1',
              name: 'recordRegeneratedDraft',
              arguments: { subject, bodyHtml },
            },
          ],
          inputTokens: 30,
          outputTokens: 20,
        };
      }
      throw new Error('unexpected non-summary tool call');
    },
  );
}

describe('RegenerateCopilotDraftUseCase (#544)', () => {
  it('returns a verified proposal without persisting it', async () => {
    const { useCase, deps } = buildDeps();
    mockSummaryAnswer(
      deps.aiProvider as any,
      '<p>Dear Công ty Alpha, please pay 7.000.000 VNĐ by 20/12/2026.</p>',
    );

    const result = await useCase.execute({
      id: 'draft-1',
      tone: DraftTone.FIRM,
      language: DraftLanguage.EN,
    });

    expect(result.tone).toBe(DraftTone.FIRM);
    expect(result.language).toBe(DraftLanguage.EN);
    expect(result.subject).toContain('HD-9');
    expect(deps.draftRepo.save).not.toHaveBeenCalled();
    expect(
      deps.planLimitService.enforceCopilotDraftRegenerationLimit,
    ).toHaveBeenCalled();
    expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
      expect.objectContaining({
        promptVersion: 'copilot-draft-regenerate-v1',
        isError: false,
      }),
    );
    const promptContent = JSON.stringify(
      (deps.aiProvider.createChatCompletion as jest.Mock).mock.calls[0][0],
    );
    expect(promptContent).toContain('7000000');
    expect(promptContent).toContain('20/12/2026');
    expect(promptContent).toContain('HD-9');
    expect(promptContent).toContain('alpha@example.com');
  });

  it('defaults tone/language to the values stored on the draft', async () => {
    const { useCase, deps } = buildDeps();
    mockSummaryAnswer(
      deps.aiProvider as any,
      '<p>Kính gửi Công ty Alpha, số tiền còn nợ là 7.000.000 VNĐ, hạn thanh toán 20/12/2026.</p>',
      'Nhắc thanh toán HD-9',
    );

    const result = await useCase.execute({ id: 'draft-1' });

    expect(result.tone).toBe(DraftTone.POLITE);
    expect(result.language).toBe(DraftLanguage.VI);
  });

  it('rejects a proposal that drops the real amount', async () => {
    const { useCase, deps } = buildDeps();
    mockSummaryAnswer(
      deps.aiProvider as any,
      '<p>Dear customer, please pay by 20/12/2026.</p>',
    );

    await expect(
      useCase.execute({ id: 'draft-1', tone: DraftTone.FIRM }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INTERNAL_SERVER_ERROR });
    expect(deps.draftRepo.save).not.toHaveBeenCalled();
  });

  it('rejects a proposal whose amount only appears inside a larger number', async () => {
    const { useCase, deps } = buildDeps();
    mockSummaryAnswer(
      deps.aiProvider as any,
      '<p>Please pay 17.000.000 VND by 20/12/2026.</p>',
    );

    await expect(
      useCase.execute({ id: 'draft-1', tone: DraftTone.FIRM }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.INTERNAL_SERVER_ERROR });
  });

  it('blocks regeneration while a send confirmation is pending', async () => {
    const { useCase, deps } = buildDeps({
      pendingActionRepo: {
        findLatestForDraftIds: jest.fn().mockResolvedValue(
          new Map([
            [
              'draft-1',
              {
                id: 'action-1',
                status: 'PENDING',
                createdAt: new Date(),
              },
            ],
          ]),
        ),
      },
    });
    mockSummaryAnswer(deps.aiProvider as any, '<p>7.000.000 20/12/2026</p>');

    await expect(useCase.execute({ id: 'draft-1' })).rejects.toMatchObject({
      errorCode: ErrorCode.CONFLICT,
    });
    expect(
      deps.aiProvider.createChatCompletion as jest.Mock,
    ).not.toHaveBeenCalled();
  });

  it('returns NOT_FOUND for another user draft', async () => {
    const { useCase } = buildDeps({
      draftRepo: {
        findById: jest.fn().mockResolvedValue({
          id: 'draft-1',
          organizationId: 'org-1',
          userId: 'user-2',
          receivableId: 'rec-1',
          recipientEmail: 'alpha@example.com',
          subject: 'Nhắc thanh toán HD-9',
          bodyHtml: '<p>Nhắc nợ cũ.</p>',
          tone: null,
          language: null,
          createdAt: new Date(),
        }),
        save: jest.fn(),
      },
    });

    await expect(useCase.execute({ id: 'draft-1' })).rejects.toMatchObject({
      errorCode: ErrorCode.NOT_FOUND,
    });
  });

  it('surfaces the plan limit before calling the provider', async () => {
    const { useCase, deps } = buildDeps({
      planLimitService: {
        enforceCopilotDraftRegenerationLimit: jest
          .fn()
          .mockRejectedValue(
            new AppError(ErrorCode.PLAN_LIMIT_EXCEEDED, 'hết quota'),
          ),
      },
    });
    mockSummaryAnswer(deps.aiProvider as any, '<p>7.000.000 20/12/2026</p>');

    await expect(useCase.execute({ id: 'draft-1' })).rejects.toMatchObject({
      errorCode: ErrorCode.PLAN_LIMIT_EXCEEDED,
    });
    expect(
      deps.aiProvider.createChatCompletion as jest.Mock,
    ).not.toHaveBeenCalled();
  });
});
