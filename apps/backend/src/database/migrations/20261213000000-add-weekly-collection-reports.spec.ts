import { AddWeeklyCollectionReports20261213000000 } from './20261213000000-add-weekly-collection-reports';

describe('AddWeeklyCollectionReports20261213000000', () => {
  it('creates report and settings tables with tenant idempotency indexes', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const migration = new AddWeeklyCollectionReports20261213000000();

    await migration.up({ query } as never);

    const sql = query.mock.calls
      .map(([statement]) => statement as string)
      .join('\n');
    expect(sql).toContain('weekly_collection_reports');
    expect(sql).toContain('weekly_collection_report_settings');
    expect(sql).toContain('"organizationId", "weekStart"');
    expect(sql).toContain('"collectedAmount" bigint NOT NULL');
    expect(sql).toContain('"outstandingAmount" bigint NOT NULL');
    expect(sql).toContain('"topOverdue" jsonb NOT NULL');
    expect(sql).toContain('"version" integer NOT NULL DEFAULT 1');
  });

  it('drops both tables on rollback', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const migration = new AddWeeklyCollectionReports20261213000000();

    await migration.down({ query } as never);

    const sql = query.mock.calls
      .map(([statement]) => statement as string)
      .join('\n');
    expect(sql).toContain('weekly_collection_report_settings');
    expect(sql).toContain('weekly_collection_reports');
  });
});
