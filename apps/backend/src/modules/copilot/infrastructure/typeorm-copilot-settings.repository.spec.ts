import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';
import { TypeOrmCopilotSettingsRepository } from './typeorm-copilot-settings.repository';

describe('TypeOrmCopilotSettingsRepository', () => {
  function buildRepository() {
    const query = jest.fn();
    const transaction = jest.fn(
      async (callback: (manager: { query: typeof query }) => unknown) =>
        callback({ query }),
    );
    const tenantContext = {
      getOrganizationId: jest.fn(() => 'org-1'),
    } as unknown as TenantContextService;
    const settingsRepo = { findOne: jest.fn() };
    const pinnedRepo = { find: jest.fn(), count: jest.fn(), delete: jest.fn() };
    const repository = new TypeOrmCopilotSettingsRepository(
      settingsRepo as never,
      pinnedRepo as never,
      { query, transaction } as never,
      tenantContext,
    );
    return { repository, query, transaction, settingsRepo, pinnedRepo };
  }

  it('reads the organization row with specific columns and maps it', async () => {
    const { repository, settingsRepo } = buildRepository();
    settingsRepo.findOne.mockResolvedValue({
      organizationId: 'org-1',
      defaultTone: DraftTone.FIRM,
      defaultLanguage: DraftLanguage.EN,
      version: 4,
    });

    await expect(repository.findSettings('org-1')).resolves.toEqual(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.FIRM,
        defaultLanguage: DraftLanguage.EN,
        version: 4,
      }),
    );
    expect(settingsRepo.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1' },
        select: expect.objectContaining({ organizationId: true }),
      }),
    );
    const select = settingsRepo.findOne.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('id');
  });

  it('returns null when the organization has no row', async () => {
    const { repository, settingsRepo } = buildRepository();
    settingsRepo.findOne.mockResolvedValue(null);

    await expect(repository.findSettings('org-1')).resolves.toBeNull();
  });

  it('refuses to read another organization', async () => {
    const { repository } = buildRepository();

    await expect(repository.findSettings('org-2')).rejects.toMatchObject({
      errorCode: ErrorCode.TENANT_MISMATCH,
    });
  });

  it('updates existing settings with the version as the optimistic lock', async () => {
    const { repository, query, transaction } = buildRepository();
    // The Postgres driver returns UPDATE results as [rows, rowCount].
    query.mockResolvedValueOnce([[{ version: 3 }], 1]);

    await repository.saveSettings(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.POLITE,
        defaultLanguage: null,
        version: 2,
      }),
    );

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('UPDATE copilot_organization_settings');
    expect(sql).toContain('"organizationId" = $1');
    expect(params).toEqual(['org-1', DraftTone.POLITE, null, 2]);
  });

  it('does not treat a matched-nothing update as success', async () => {
    const { repository, query } = buildRepository();
    // Exactly what the driver returns when the version predicate matches no
    // row: an empty rows array is still truthy in a naive length check.
    query
      .mockResolvedValueOnce([[], 0])
      .mockResolvedValueOnce([{ version: 1 }]);

    await repository.saveSettings(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.FIRM,
        defaultLanguage: null,
        version: 9,
      }),
    );

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain(
      'INSERT INTO copilot_organization_settings',
    );
  });

  it('inserts the first settings row when none exists', async () => {
    const { repository, query } = buildRepository();
    // UPDATE: [rows, rowCount]; INSERT: rows directly.
    query
      .mockResolvedValueOnce([[], 0])
      .mockResolvedValueOnce([{ version: 1 }]);

    await repository.saveSettings(
      CopilotOrganizationSettings.defaults('org-1'),
    );

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][0]).toContain(
      'INSERT INTO copilot_organization_settings',
    );
    expect(query.mock.calls[1][0]).toContain(
      'ON CONFLICT ("organizationId") DO NOTHING',
    );
  });

  it('reports a conflict when a concurrent write won the row', async () => {
    const { repository, query } = buildRepository();
    query.mockResolvedValueOnce([[], 0]).mockResolvedValueOnce([]);

    await expect(
      repository.saveSettings(CopilotOrganizationSettings.defaults('org-1')),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.OPTIMISTIC_LOCK_CONFLICT,
    });
  });

  it("lists and counts only the current user's pins", async () => {
    const { repository, pinnedRepo } = buildRepository();
    const row = {
      id: 'pin-1',
      organizationId: 'org-1',
      userId: 'user-1',
      content: 'Công nợ quá hạn tháng này?',
      createdAt: new Date('2026-12-19T00:00:00Z'),
    };
    pinnedRepo.find.mockResolvedValue([row]);
    pinnedRepo.count.mockResolvedValue(1);

    await expect(repository.listPinned('org-1', 'user-1')).resolves.toEqual([
      CopilotPinnedPrompt.create(row),
    ]);
    await expect(repository.countPinned('org-1', 'user-1')).resolves.toBe(1);
    expect(pinnedRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', userId: 'user-1' },
      }),
    );
    expect(pinnedRepo.count).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', userId: 'user-1' },
    });
  });

  it('reports a duplicate pin through the unique key', async () => {
    const { repository, query } = buildRepository();
    const prompt = CopilotPinnedPrompt.create({
      organizationId: 'org-1',
      userId: 'user-1',
      content: 'Công nợ quá hạn tháng này?',
    });
    query.mockResolvedValueOnce([{ id: prompt.id }]);
    await expect(repository.insertPinned(prompt)).resolves.toBe(true);
    expect(query.mock.calls[0][0]).toContain('ON CONFLICT');

    query.mockResolvedValueOnce([]);
    await expect(repository.insertPinned(prompt)).resolves.toBe(false);
  });

  it('reports whether a scoped pin was deleted', async () => {
    const { repository, pinnedRepo } = buildRepository();
    pinnedRepo.delete.mockResolvedValueOnce({ affected: 1 });
    await expect(
      repository.deletePinned('org-1', 'user-1', 'pin-1'),
    ).resolves.toBe(true);
    expect(pinnedRepo.delete).toHaveBeenCalledWith({
      id: 'pin-1',
      organizationId: 'org-1',
      userId: 'user-1',
    });

    pinnedRepo.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(
      repository.deletePinned('org-1', 'user-1', 'pin-1'),
    ).resolves.toBe(false);
  });
});
