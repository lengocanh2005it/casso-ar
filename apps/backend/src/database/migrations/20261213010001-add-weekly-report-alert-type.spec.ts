import { AddWeeklyReportAlertType20261213010001 } from './20261213010001-add-weekly-report-alert-type';

describe('AddWeeklyReportAlertType20261213010001', () => {
  it('adds the alert enum value idempotently', async () => {
    const query = jest.fn().mockResolvedValue(undefined);

    await new AddWeeklyReportAlertType20261213010001().up({ query } as never);

    expect(query).toHaveBeenCalledWith(
      'ALTER TYPE "alerts_type_enum" ADD VALUE IF NOT EXISTS \'WEEKLY_COLLECTION_REPORT\'',
    );
  });
});
