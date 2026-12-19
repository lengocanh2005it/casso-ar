import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { ICopilotSettingsRepository } from '../application/copilot-settings-repository.port';
import { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';
import { CopilotOrganizationSettingsOrmEntity } from './copilot-organization-settings.orm-entity';
import { CopilotPinnedPromptOrmEntity } from './copilot-pinned-prompt.orm-entity';

const SETTINGS_SELECT = {
  organizationId: true,
  defaultTone: true,
  defaultLanguage: true,
  version: true,
} as const;

const PINNED_SELECT = {
  id: true,
  organizationId: true,
  userId: true,
  content: true,
  createdAt: true,
} as const;

@Injectable()
export class TypeOrmCopilotSettingsRepository
  extends BaseRepository<CopilotOrganizationSettingsOrmEntity>
  implements ICopilotSettingsRepository
{
  constructor(
    @InjectRepository(CopilotOrganizationSettingsOrmEntity)
    repo: Repository<CopilotOrganizationSettingsOrmEntity>,
    @InjectRepository(CopilotPinnedPromptOrmEntity)
    private readonly pinnedRepo: Repository<CopilotPinnedPromptOrmEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async findSettings(
    organizationId: string,
  ): Promise<CopilotOrganizationSettings | null> {
    this.assertTenant(organizationId);
    const row = await this.scopedFindOne({}, SETTINGS_SELECT);
    return row
      ? new CopilotOrganizationSettings({
          organizationId: row.organizationId,
          defaultTone: row.defaultTone,
          defaultLanguage: row.defaultLanguage,
          version: row.version,
        })
      : null;
  }

  // Same update-then-insert-with-version pattern as weekly report settings:
  // the version predicate is the optimistic lock, and ON CONFLICT makes two
  // concurrent first writes settle on one row instead of failing the second.
  async saveSettings(settings: CopilotOrganizationSettings): Promise<void> {
    this.assertTenant(settings.organizationId);
    await this.dataSource.transaction(async (manager) => {
      // The Postgres driver returns UPDATE results as [rows, rowCount], not
      // just the returned rows: matching nothing still yields [[], 0], so the
      // affected count is the only honest signal that the lock matched.
      const [updatedRows, updatedCount]: [Array<{ version: number }>, number] =
        await manager.query(
          `
          UPDATE copilot_organization_settings
          SET "defaultTone" = $2,
            "defaultLanguage" = $3,
            "updatedAt" = now(),
            version = version + 1
          WHERE "organizationId" = $1 AND version = $4
          RETURNING version
        `,
          [
            settings.organizationId,
            settings.defaultTone,
            settings.defaultLanguage,
            settings.version,
          ],
        );
      if (updatedCount > 0 && updatedRows.length > 0) return;

      // INSERT is not an UPDATE tuple: the driver returns the rows directly
      // (an empty array when ON CONFLICT skipped the row).
      const insertedRows: Array<{ version: number }> = await manager.query(
        `
          INSERT INTO copilot_organization_settings
            ("organizationId", "defaultTone", "defaultLanguage", version)
          VALUES ($1, $2, $3, 1)
          ON CONFLICT ("organizationId") DO NOTHING
          RETURNING version
        `,
        [
          settings.organizationId,
          settings.defaultTone,
          settings.defaultLanguage,
        ],
      );
      if (insertedRows.length === 0) {
        throw new AppError(
          ErrorCode.OPTIMISTIC_LOCK_CONFLICT,
          'Cài đặt Copilot đã thay đổi, vui lòng tải lại.',
        );
      }
    });
  }

  async listPinned(
    organizationId: string,
    userId: string,
  ): Promise<CopilotPinnedPrompt[]> {
    this.assertTenant(organizationId);
    const rows = await this.pinnedRepo.find({
      select: PINNED_SELECT,
      where: { organizationId, userId },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => CopilotPinnedPrompt.create(row));
  }

  async countPinned(organizationId: string, userId: string): Promise<number> {
    this.assertTenant(organizationId);
    return this.pinnedRepo.count({ where: { organizationId, userId } });
  }

  async insertPinned(prompt: CopilotPinnedPrompt): Promise<boolean> {
    this.assertTenant(prompt.organizationId);
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `
        INSERT INTO copilot_pinned_prompts (id, "organizationId", "userId", content)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT ("organizationId", "userId", content) DO NOTHING
        RETURNING id
      `,
      [prompt.id, prompt.organizationId, prompt.userId, prompt.content],
    );
    return rows.length === 1;
  }

  async deletePinned(
    organizationId: string,
    userId: string,
    id: string,
  ): Promise<boolean> {
    this.assertTenant(organizationId);
    const result = await this.pinnedRepo.delete({ id, organizationId, userId });
    return (result.affected ?? 0) > 0;
  }

  private assertTenant(organizationId: string): void {
    if (this.tenantContext.getOrganizationId() !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Tổ chức không khớp với ngữ cảnh hiện tại.',
      );
    }
  }
}
