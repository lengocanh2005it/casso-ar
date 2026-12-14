import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import { renderWeeklyCollectionReportEmail } from './weekly-collection-report-email';

describe('renderWeeklyCollectionReportEmail', () => {
  it('renders the snapshot as escaped HTML and readable text', () => {
    const report = new WeeklyCollectionReport({
      id: 'report-1',
      organizationId: 'org-1',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-14',
      periodFrom: new Date('2026-12-06T17:00:00.000Z'),
      periodToExclusive: new Date('2026-12-13T17:00:00.000Z'),
      copilotTurnCount: 3,
      draftsCreated: 2,
      draftsSent: 1,
      collectedAmount: '9000000',
      outstandingAmount: '7000000',
      topOverdue: [
        {
          receivableId: 'rec-1',
          customerName: '<ACME>',
          invoiceNumber: 'INV-1',
          remainingAmount: '5000000',
          dueDate: '2026-12-01',
        },
      ],
      exceptionQueueCount: 4,
      createdAt: new Date('2026-12-14T01:00:00.000Z'),
    });

    const content = renderWeeklyCollectionReportEmail(report, '<Org>');

    expect(content.subject).toContain('07/12/2026');
    expect(content.html).toContain('&lt;Org&gt;');
    expect(content.html).toContain('&lt;ACME&gt;');
    expect(content.html).not.toContain('<ACME>');
    expect(content.text).toContain('9.000.000 ₫');
    expect(content.text).toContain('5.000.000 ₫');
  });
});
