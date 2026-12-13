import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { CopilotDraft } from './draft-repository.port';
import type { CopilotPendingAction } from './pending-action-repository.port';
import { UpdateCopilotDraftUseCase } from './update-copilot-draft.usecase';

function buildDraft(overrides: Partial<CopilotDraft> = {}): CopilotDraft {
  return {
    id: 'draft-1',
    organizationId: 'org-1',
    userId: 'user-1',
    receivableId: 'rec-1',
    recipientEmail: 'ap@abc.vn',
    subject: 'Nhắc thanh toán',
    bodyHtml: '<p>cũ</p>',
    tone: null,
    language: null,
    createdAt: new Date('2026-08-10T00:00:00Z'),
    ...overrides,
  };
}

function buildDeps(overrides: {
  draft?: CopilotDraft | null;
  latestAction?: CopilotPendingAction | null;
}) {
  const draftRepo = {
    findById: jest
      .fn()
      .mockResolvedValue(
        overrides.draft === undefined ? buildDraft() : overrides.draft,
      ),
    findByIdForUpdate: jest
      .fn()
      .mockResolvedValue(
        overrides.draft === undefined ? buildDraft() : overrides.draft,
      ),
    save: jest.fn(),
  };
  const pendingActionRepo = {
    findLatestForDraftIds: jest
      .fn()
      .mockResolvedValue(
        overrides.latestAction
          ? new Map([['draft-1', overrides.latestAction]])
          : new Map(),
      ),
  };
  const tenantContext = {
    getCurrentUser: () => ({
      userId: 'user-1',
      organizationId: 'org-1',
      role: 'ACCOUNTANT',
    }),
  } as unknown as TenantContextService;
  const dataSource = {
    transaction: jest.fn((callback: (manager: object) => unknown) =>
      callback({}),
    ),
  };
  return { draftRepo, pendingActionRepo, tenantContext, dataSource };
}

describe('UpdateCopilotDraftUseCase', () => {
  it('updates only the provided fields and returns the derived status', async () => {
    const deps = buildDeps({ latestAction: null });
    const useCase = new UpdateCopilotDraftUseCase(
      deps.draftRepo as never,
      deps.pendingActionRepo as never,
      deps.tenantContext,
      deps.dataSource as never,
    );

    const result = await useCase.execute({
      id: 'draft-1',
      subject: 'Tiêu đề mới',
    });

    expect(deps.draftRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'draft-1',
        subject: 'Tiêu đề mới',
        bodyHtml: '<p>cũ</p>',
      }),
      {},
    );
    expect(result).toMatchObject({
      id: 'draft-1',
      subject: 'Tiêu đề mới',
      bodyHtml: '<p>cũ</p>',
      status: 'DRAFTED',
      pendingActionId: null,
    });
  });

  it('allows editing a PENDING draft so the batch confirmation screen can revise it before sending (#548)', async () => {
    const deps = buildDeps({
      latestAction: {
        id: 'action-1',
        organizationId: 'org-1',
        conversationId: 'conv-1',
        actionType: 'SEND_REMINDER_EMAIL',
        payload: { draftId: 'draft-1', receivableId: 'rec-1' },
        status: 'PENDING',
        createdAt: new Date(Date.now() - 60_000),
        resolvedAt: null,
        resolvedByUserId: null,
      },
    });
    const useCase = new UpdateCopilotDraftUseCase(
      deps.draftRepo as never,
      deps.pendingActionRepo as never,
      deps.tenantContext,
      deps.dataSource as never,
    );

    const result = await useCase.execute({ id: 'draft-1', subject: 'x' });

    expect(deps.draftRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'draft-1', subject: 'x' }),
      {},
    );
    expect(result).toMatchObject({
      id: 'draft-1',
      subject: 'x',
      status: 'PENDING',
      pendingActionId: 'action-1',
    });
  });

  it('throws NOT_FOUND when the draft belongs to another user', async () => {
    const deps = buildDeps({ draft: buildDraft({ userId: 'someone-else' }) });
    const useCase = new UpdateCopilotDraftUseCase(
      deps.draftRepo as never,
      deps.pendingActionRepo as never,
      deps.tenantContext,
      deps.dataSource as never,
    );

    await expect(
      useCase.execute({ id: 'draft-1', subject: 'x' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.NOT_FOUND });
  });

  it('sanitizes bodyHtml before saving a manual edit', async () => {
    const deps = buildDeps({ latestAction: null });
    const useCase = new UpdateCopilotDraftUseCase(
      deps.draftRepo as never,
      deps.pendingActionRepo as never,
      deps.tenantContext,
      deps.dataSource as never,
    );

    await useCase.execute({
      id: 'draft-1',
      bodyHtml: '<p>Hello</p><script>alert(1)</script>',
    });

    expect(deps.draftRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        bodyHtml: expect.not.stringContaining('<script'),
      }),
      expect.anything(),
    );
  });

  it('updates tone/language only when provided (#544)', async () => {
    const deps = buildDeps({
      draft: buildDraft({ tone: DraftTone.POLITE, language: DraftLanguage.VI }),
      latestAction: null,
    });
    const useCase = new UpdateCopilotDraftUseCase(
      deps.draftRepo as never,
      deps.pendingActionRepo as never,
      deps.tenantContext,
      deps.dataSource as never,
    );

    await useCase.execute({
      id: 'draft-1',
      subject: 'Bản mới',
      tone: DraftTone.FRIENDLY,
      language: DraftLanguage.EN,
    });

    expect(deps.draftRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: DraftTone.FRIENDLY,
        language: DraftLanguage.EN,
      }),
      expect.anything(),
    );

    const manualDeps = buildDeps({
      draft: buildDraft({ tone: DraftTone.POLITE, language: DraftLanguage.VI }),
      latestAction: null,
    });
    const manualUseCase = new UpdateCopilotDraftUseCase(
      manualDeps.draftRepo as never,
      manualDeps.pendingActionRepo as never,
      manualDeps.tenantContext,
      manualDeps.dataSource as never,
    );
    await manualUseCase.execute({ id: 'draft-1', subject: 'Sửa tay' });
    expect(manualDeps.draftRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: DraftTone.POLITE,
        language: DraftLanguage.VI,
      }),
      expect.anything(),
    );
  });
});
