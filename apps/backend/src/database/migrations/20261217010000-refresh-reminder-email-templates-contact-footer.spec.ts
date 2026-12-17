import type { QueryRunner } from 'typeorm';
import { buildDefaultEmailTemplates } from '../../modules/email-templates/application/seed-default-email-templates';
import { RefreshReminderEmailTemplatesContactFooter20261217010000 } from './20261217010000-refresh-reminder-email-templates-contact-footer';

describe('RefreshReminderEmailTemplatesContactFooter20261217010000', () => {
  it('rewrites only untouched default reminder templates', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new RefreshReminderEmailTemplatesContactFooter20261217010000().up(
      runner,
    );

    expect(query).toHaveBeenCalledTimes(4);
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toContain('t."organizationId" = original."organizationId"');
      expect(sql).toContain('t."bodyHtml" = original."bodyHtml"');
      expect(sql).toContain('"isDefault" = true');
      // The new body drops the dead CTA and adds the contact line.
      expect(params[0]).not.toContain('email-cta');
      expect(params[0]).toContain('{{contactEmail}}');
      // Matching on the previous body is what protects user edits.
      expect(params[4]).not.toBe(params[0]);
    }
  });

  it('targets exactly the bodies the previous migration wrote', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new RefreshReminderEmailTemplatesContactFooter20261217010000().up(
      runner,
    );

    const current = buildDefaultEmailTemplates('migration', new Date(0));
    for (const [index, [, params]] of query.mock.calls.entries()) {
      expect(params[2]).toBe(current[index].name);
      expect(params[3]).toBe(current[index].subject);
    }
  });
});
