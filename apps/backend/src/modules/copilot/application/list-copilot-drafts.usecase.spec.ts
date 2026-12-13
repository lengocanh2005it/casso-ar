import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { ICustomerRepository } from '../../customers/application/customer-repository.port';
import type { IInvoiceRepository } from '../../invoices/application/invoice-repository.port';
import type { IReceivableRepository } from '../../receivables/application/receivable-repository.port';
import type { CopilotDraft } from './draft-repository.port';
import { ListCopilotDraftsUseCase } from './list-copilot-drafts.usecase';
import type { CopilotPendingAction } from './pending-action-repository.port';

function buildDraft(id: string, createdAt: string): CopilotDraft {
  return {
    id,
    organizationId: 'org-1',
    userId: 'user-1',
    receivableId: `rec-${id}`,
    recipientEmail: 'ap@abc.vn',
    subject: `Draft ${id}`,
    bodyHtml: '<p>body</p>',
    tone: null,
    language: null,
    createdAt: new Date(createdAt),
  };
}

const tenantContext = {
  getCurrentUser: () => ({
    userId: 'user-1',
    organizationId: 'org-1',
    role: 'ACCOUNTANT',
  }),
} as unknown as TenantContextService;

function buildUseCase(drafts: CopilotDraft[]) {
  return new ListCopilotDraftsUseCase(
    { findAllForUser: jest.fn().mockResolvedValue(drafts) } as never,
    { findLatestForDraftIds: jest.fn().mockResolvedValue(new Map()) } as never,
    tenantContext,
    { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
    { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
    { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
  );
}

function buildAction(
  draftId: string,
  status: CopilotPendingAction['status'],
  createdAt: string,
): CopilotPendingAction {
  return {
    id: `action-${draftId}`,
    organizationId: 'org-1',
    conversationId: 'conv-1',
    actionType: 'SEND_REMINDER_EMAIL',
    payload: { draftId, receivableId: `rec-${draftId}` },
    status,
    createdAt: new Date(createdAt),
    resolvedAt: null,
    resolvedByUserId: null,
  };
}

describe('ListCopilotDraftsUseCase', () => {
  it('derives status per draft, filters by status, and paginates in memory', async () => {
    const drafts = [
      buildDraft('d1', '2026-08-14T10:00:00Z'),
      buildDraft('d2', '2026-08-14T09:00:00Z'),
      buildDraft('d3', '2026-08-14T08:00:00Z'),
    ];
    const draftRepo = {
      findAllForUser: jest.fn().mockResolvedValue(drafts),
    };
    const actionsMap = new Map([
      ['d1', buildAction('d1', 'CANCELLED', '2026-08-14T10:01:00Z')],
      // d2 has no action -> DRAFTED
      ['d3', buildAction('d3', 'CONFIRMED', '2026-08-14T08:01:00Z')],
    ]);
    const pendingActionRepo = {
      findLatestForDraftIds: jest.fn().mockResolvedValue(actionsMap),
    };
    const useCase = new ListCopilotDraftsUseCase(
      draftRepo as never,
      pendingActionRepo as never,
      tenantContext,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
    );

    const all = await useCase.execute(1, 20);
    expect(all.total).toBe(3);
    expect(all.items.map((item) => [item.id, item.status])).toEqual([
      ['d1', 'CANCELLED'],
      ['d2', 'DRAFTED'],
      ['d3', 'CONFIRMED'],
    ]);
    expect(all.items[0].pendingActionId).toBe('action-d1');
    expect(all.items[1].pendingActionId).toBeNull();

    const filtered = await useCase.execute(1, 20, 'DRAFTED');
    expect(filtered.total).toBe(1);
    expect(filtered.items.map((item) => item.id)).toEqual(['d2']);

    const paged = await useCase.execute(2, 2);
    expect(paged.total).toBe(3);
    expect(paged.items.map((item) => item.id)).toEqual(['d3']);
  });

  it('throws UNAUTHORIZED when there is no current user', async () => {
    const tenantContext = {
      getCurrentUser: () => undefined,
    } as unknown as TenantContextService;
    const useCase = new ListCopilotDraftsUseCase(
      { findAllForUser: jest.fn() } as never,
      { findLatestForDraftIds: jest.fn() } as never,
      tenantContext,
      { findByIds: jest.fn() } as never,
      { findByIds: jest.fn() } as never,
      { findByIds: jest.fn() } as never,
    );

    await expect(useCase.execute(1, 20)).rejects.toMatchObject({
      errorCode: ErrorCode.UNAUTHORIZED,
    });
  });

  it('searches drafts by subject, customer name or invoice number', async () => {
    const drafts = [
      buildDraft('d1', '2026-08-14T10:00:00Z'),
      buildDraft('d2', '2026-08-14T09:00:00Z'),
      buildDraft('d3', '2026-08-14T08:00:00Z'),
    ];
    drafts[0].subject = 'Nhắc thanh toán HD-9';
    drafts[1].subject = 'Thông báo công nợ';
    drafts[2].subject = 'Chúc mừng năm mới';
    const receivableRepo = {
      findByIds: jest.fn().mockResolvedValue(
        new Map([
          ['rec-d1', { id: 'rec-d1', customerId: 'cus-1', invoiceId: 'inv-1' }],
          ['rec-d2', { id: 'rec-d2', customerId: 'cus-2', invoiceId: null }],
          ['rec-d3', { id: 'rec-d3', customerId: 'cus-3', invoiceId: null }],
        ]),
      ),
    };
    const customerRepo = {
      findByIds: jest.fn().mockResolvedValue(
        new Map([
          ['cus-1', { id: 'cus-1', name: 'Công ty Alpha' }],
          ['cus-2', { id: 'cus-2', name: 'Công ty Beta' }],
          ['cus-3', { id: 'cus-3', name: 'Công ty Gamma' }],
        ]),
      ),
    };
    const invoiceRepo = {
      findByIds: jest
        .fn()
        .mockResolvedValue(
          new Map([['inv-1', { id: 'inv-1', invoiceNumber: 'HD-9' }]]),
        ),
    };
    const useCase = new ListCopilotDraftsUseCase(
      { findAllForUser: jest.fn().mockResolvedValue(drafts) } as never,
      {
        findLatestForDraftIds: jest.fn().mockResolvedValue(new Map()),
      } as never,
      tenantContext,
      receivableRepo as unknown as IReceivableRepository,
      customerRepo as unknown as ICustomerRepository,
      invoiceRepo as unknown as IInvoiceRepository,
    );

    const bySubject = await useCase.execute(1, 20, undefined, 'hd-9');
    expect(bySubject.items.map((item) => item.id)).toEqual(['d1']);

    const byCustomer = await useCase.execute(1, 20, undefined, 'beta');
    expect(byCustomer.items.map((item) => item.id)).toEqual(['d2']);

    const byInvoice = await useCase.execute(1, 20, undefined, 'hd-9');
    expect(byInvoice.items.map((item) => item.id)).toEqual(['d1']);

    const noMatch = await useCase.execute(1, 20, undefined, 'không ai');
    expect(noMatch).toEqual({ items: [], total: 0 });
  });

  it('applies search after the status filter and paginates the result', async () => {
    const drafts = [
      buildDraft('d1', '2026-08-14T10:00:00Z'),
      buildDraft('d2', '2026-08-14T09:00:00Z'),
      buildDraft('d3', '2026-08-14T08:00:00Z'),
    ];
    const draftRepo = { findAllForUser: jest.fn().mockResolvedValue(drafts) };
    const pendingActionRepo = {
      findLatestForDraftIds: jest
        .fn()
        .mockResolvedValue(
          new Map([
            ['d2', buildAction('d2', 'CANCELLED', '2026-08-14T09:01:00Z')],
          ]),
        ),
    };
    const useCase = new ListCopilotDraftsUseCase(
      draftRepo as never,
      pendingActionRepo as never,
      tenantContext,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
    );

    const filtered = await useCase.execute(1, 20, 'CANCELLED', 'Draft');
    expect(filtered.items.map((item) => item.id)).toEqual(['d2']);

    const paged = await useCase.execute(2, 2, undefined, 'Draft');
    expect(paged.total).toBe(3);
    expect(paged.items.map((item) => item.id)).toEqual(['d3']);
  });

  it('treats regex metacharacters in the search term literally', async () => {
    const drafts = [
      buildDraft('d1', '2026-08-14T10:00:00Z'),
      buildDraft('d2', '2026-08-14T09:00:00Z'),
    ];
    drafts[0].subject = 'Mã A1B';
    drafts[1].subject = 'Mã A.B';

    const useCase = buildUseCase(drafts);

    // A regex would treat `.` as any character and match both.
    const result = await useCase.execute(1, 20, undefined, 'A.B');
    expect(result.items.map((item) => item.id)).toEqual(['d2']);
  });

  it('never searches drafts owned by another user or organization', async () => {
    const own = buildDraft('d1', '2026-08-14T10:00:00Z');
    own.organizationId = 'org-1';
    own.userId = 'user-1';
    own.subject = 'Nhắc thanh toán Alpha';

    const foreignUser = {
      ...buildDraft('d2', '2026-08-14T09:00:00Z'),
      organizationId: 'org-1',
      userId: 'user-2',
      subject: 'Nhắc thanh toán Alpha của người khác',
    };
    const foreignOrg = {
      ...buildDraft('d3', '2026-08-14T08:00:00Z'),
      organizationId: 'org-2',
      userId: 'user-1',
      subject: 'Nhắc thanh toán Alpha ở tổ chức khác',
    };

    // The repository only ever returns rows for the current user/org; the use
    // case must not widen that set while searching.
    const draftRepo = {
      findAllForUser: jest
        .fn()
        .mockImplementation((userId: string) =>
          Promise.resolve(
            [own, foreignUser, foreignOrg].filter(
              (draft) =>
                draft.userId === userId && draft.organizationId === 'org-1',
            ),
          ),
        ),
    };
    const useCase = new ListCopilotDraftsUseCase(
      draftRepo as never,
      {
        findLatestForDraftIds: jest.fn().mockResolvedValue(new Map()),
      } as never,
      tenantContext,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
      { findByIds: jest.fn().mockResolvedValue(new Map()) } as never,
    );

    const result = await useCase.execute(1, 20, undefined, 'alpha');

    expect(result.items.map((item) => item.id)).toEqual(['d1']);
    expect(draftRepo.findAllForUser).toHaveBeenCalledWith('user-1');
  });
});
