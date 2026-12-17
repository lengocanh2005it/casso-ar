import type { QueryRunner } from 'typeorm';
import { buildDefaultEmailTemplates } from '../../modules/email-templates/application/seed-default-email-templates';
import { RefreshReminderEmailTemplatesPaymentBlock20261217000000 } from './20261217000000-refresh-reminder-email-templates-payment-block';

describe('RefreshReminderEmailTemplatesPaymentBlock20261217000000', () => {
  it('rewrites only untouched default reminder templates', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new RefreshReminderEmailTemplatesPaymentBlock20261217000000().up(
      runner,
    );

    // One statement per default template, matching on the exact old body.
    expect(query).toHaveBeenCalledTimes(4);
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toContain('t."organizationId" = original."organizationId"');
      expect(sql).toContain('t."bodyHtml" = original."bodyHtml"');
      expect(sql).toContain('"isDefault" = true');
      expect(params[0]).toContain('{{bankAccount}}');
      expect(params[0]).toContain('{{bankAccountHolder}}');
      // The previous body is the match key, so it must differ from the new one.
      expect(params[4]).not.toBe(params[0]);
    }
  });

  it('targets exactly the bodies the previous refresh migration wrote', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new RefreshReminderEmailTemplatesPaymentBlock20261217000000().up(
      runner,
    );

    const current = buildDefaultEmailTemplates('migration', new Date(0));
    for (const [index, [, params]] of query.mock.calls.entries()) {
      expect(params[2]).toBe(current[index].name);
      expect(params[3]).toBe(current[index].subject);
    }
  });
});
