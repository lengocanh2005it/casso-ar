import { SmtpConfigStatus } from '../../smtp-config/domain/organization-smtp-config';
import type { ReminderDeliveryLockResult } from '../application/email-queue.port';
import { EmailQueueProcessor } from './email-queue.processor';

function buildJob(
  overrides: Partial<{
    attemptsMade: number;
    attempts: number;
    forceProvider: 'RESEND';
    fromName?: string;
  }> = {},
) {
  return {
    name: 'send-reminder-email',
    id: 'exec-1',
    data: {
      reminderExecutionId: 'exec-1',
      receivableId: 'rec-1',
      organizationId: 'org-1',
      to: 'customer@example.com',
      replyTo: 'owner@example.com',
      subject: 'Payment reminder',
      html: '<p>Due</p>',
      ...(overrides.forceProvider
        ? { forceProvider: overrides.forceProvider }
        : {}),
      ...(overrides.fromName ? { fromName: overrides.fromName } : {}),
    },
    attemptsMade: overrides.attemptsMade ?? 1,
    opts: { attempts: overrides.attempts ?? 3 },
  } as any;
}

function buildProcessor(
  deps: ReturnType<typeof buildDeps>,
): EmailQueueProcessor {
  return new EmailQueueProcessor(
    deps.resolver as any,
    deps.executionRepo as any,
    deps.smtpConfigRepo as any,
    deps.membershipRepo as any,
    deps.userRepo as any,
    deps.tenantContext as any,
    deps.eventEmitter as any,
    deps.metrics as any,
    deps.requestIdStore as any,
    deps.emailQueue as any,
    deps.storage as any,
  );
}

function buildDeps() {
  return {
    resolver: { resolve: jest.fn() },
    executionRepo: {
      getStatus: jest.fn().mockResolvedValue('PENDING'),
      findById: jest.fn().mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: null,
        minIntervalDays: null,
        status: 'PENDING',
      }),
      findLatestSentByReceivableIds: jest.fn().mockResolvedValue(new Map()),
      recoverMinIntervalDays: jest.fn().mockResolvedValue(null),
      markSkippedIfPending: jest.fn(),
      updateSendResult: jest.fn(),
    },
    smtpConfigRepo: {
      findByOrganizationId: jest.fn().mockResolvedValue(null),
      save: jest.fn(),
      markFailedIfVersionMatches: jest.fn().mockResolvedValue(true),
    },
    membershipRepo: {
      findOwnerByOrganization: jest.fn().mockResolvedValue({
        userId: 'owner-1',
      }),
    },
    userRepo: {
      findById: jest.fn().mockResolvedValue({ email: 'owner@congtyb.vn' }),
    },
    tenantContext: {
      run: jest.fn((_user: unknown, callback: () => Promise<void>) =>
        callback(),
      ),
    },
    eventEmitter: { emit: jest.fn() },
    metrics: { incrementBullmqJobFailed: jest.fn() },
    requestIdStore: {
      run: jest.fn((_id: string, callback: () => Promise<void>) => callback()),
      getRequestId: jest.fn().mockReturnValue('request-1'),
    },
    emailQueue: {
      add: jest.fn(),
      runWithReceivableDeliveryLock: jest.fn(
        async (
          _organizationId: string,
          _receivableId: string,
          operation: (signal: AbortSignal) => Promise<unknown>,
        ): Promise<ReminderDeliveryLockResult<unknown>> => ({
          acquired: true,
          value: await operation(new AbortController().signal),
          leaseLost: false,
        }),
      ),
      runWithReminderDeliveryLock: jest.fn(
        async (
          _executionId: string,
          operation: () => Promise<unknown>,
        ): Promise<ReminderDeliveryLockResult<unknown>> => ({
          acquired: true,
          value: await operation(),
          leaseLost: false,
        }),
      ),
      isReminderJobFailureCurrent: jest.fn().mockResolvedValue(true),
    },
    storage: {
      exists: jest.fn().mockResolvedValue(true),
      read: jest.fn().mockResolvedValue(Buffer.from('file-bytes')),
    },
  };
}

describe('EmailQueueProcessor', () => {
  it('passes auth email text and branding attachments to the Resend provider', async () => {
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'auth-msg-1' }),
    };
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue(emailProvider);
    const processor = buildProcessor(deps);

    await processor.process({
      name: 'send-auth-email',
      id: 'auth-1',
      data: {
        to: 'owner@example.com',
        subject: 'Xác thực địa chỉ email',
        html: '<p>Verify</p>',
        text: 'Verify',
        attachments: [
          {
            filename: 'casso-ar-logo.png',
            content: 'base64-logo',
            contentId: 'casso-ar-logo',
            contentType: 'image/png',
          },
        ],
        emailType: 'AUTH_VERIFICATION',
      },
    } as any);

    expect(emailProvider.send).toHaveBeenCalledWith(
      'owner@example.com',
      'Xác thực địa chỉ email',
      '<p>Verify</p>',
      { emailType: 'AUTH_VERIFICATION' },
      undefined,
      undefined,
      {
        text: 'Verify',
        attachments: [
          expect.objectContaining({
            filename: 'casso-ar-logo.png',
            contentId: 'casso-ar-logo',
          }),
        ],
      },
    );
  });

  it('passes owner-alert branding attachments to the Resend provider', async () => {
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'alert-msg-1' }),
    };
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue(emailProvider);
    const processor = buildProcessor(deps);

    await processor.process({
      name: 'send-owner-alert',
      id: 'alert-1',
      data: {
        organizationId: 'org-1',
        to: 'owner@example.com',
        subject: 'Thông báo Casso',
        html: '<p>Alert</p>',
        text: 'Alert',
        attachments: [
          {
            filename: 'casso-ar-logo.png',
            content: 'base64-logo',
            contentId: 'casso-ar-logo',
            contentType: 'image/png',
          },
        ],
      },
    } as any);

    expect(emailProvider.send).toHaveBeenCalledWith(
      'owner@example.com',
      'Thông báo Casso',
      '<p>Alert</p>',
      { emailType: 'OWNER_ALERT' },
      undefined,
      undefined,
      {
        text: 'Alert',
        attachments: [expect.objectContaining({ contentId: 'casso-ar-logo' })],
      },
    );
  });

  it('sends the email and records SENT with the provider id', async () => {
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue(emailProvider);
    const processor = buildProcessor(deps);

    await processor.process(buildJob());

    expect(deps.resolver.resolve).toHaveBeenCalledWith('org-1', undefined);
    expect(emailProvider.send).toHaveBeenCalledWith(
      'customer@example.com',
      'Payment reminder',
      '<p>Due</p>',
      { reminderExecutionId: 'exec-1' },
      'owner@example.com',
      undefined,
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        idempotencyKey: expect.stringMatching(/^reminder-/),
      }),
    );
    expect(deps.executionRepo.updateSendResult).toHaveBeenCalledWith(
      'exec-1',
      'SENT',
      'msg-1',
    );
    expect(deps.eventEmitter.emit).toHaveBeenCalledWith(
      'reminder.execution.completed',
      {
        id: 'exec-1',
        status: 'SENT',
        providerMessageId: 'msg-1',
        organizationId: 'org-1',
      },
    );
    expect(deps.requestIdStore.run).toHaveBeenCalledWith(
      'bullmq:exec-1',
      expect.any(Function),
    );
    expect(deps.emailQueue.runWithReceivableDeliveryLock).toHaveBeenCalledWith(
      'org-1',
      'rec-1',
      expect.any(Function),
      expect.any(Number),
    );
    expect(
      deps.executionRepo.findLatestSentByReceivableIds,
    ).toHaveBeenCalledWith(['rec-1']);
  });

  it('suppresses a delayed automated job when a manual send falls inside its captured interval', async () => {
    const now = new Date('2026-10-08T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      const deps = buildDeps();
      const emailProvider = {
        send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
      };
      deps.resolver.resolve.mockResolvedValue(emailProvider);
      deps.executionRepo.findById.mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: 'rule-1',
        minIntervalDays: 7,
        status: 'PENDING',
      });
      deps.executionRepo.findLatestSentByReceivableIds.mockResolvedValue(
        new Map([
          ['rec-1', { sentAt: new Date(now.getTime() - 24 * 60 * 60 * 1000) }],
        ]),
      );

      await buildProcessor(deps).process(buildJob());

      expect(deps.executionRepo.markSkippedIfPending).toHaveBeenCalledWith(
        'exec-1',
        'RATE_LIMITED',
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('allows automated delivery at the exact elapsed-time threshold', async () => {
    const now = new Date('2026-10-08T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      const deps = buildDeps();
      const emailProvider = {
        send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
      };
      deps.resolver.resolve.mockResolvedValue(emailProvider);
      deps.executionRepo.findById.mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: 'rule-1',
        minIntervalDays: 7,
        status: 'PENDING',
      });
      deps.executionRepo.findLatestSentByReceivableIds.mockResolvedValue(
        new Map([
          [
            'rec-1',
            { sentAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
          ],
        ]),
      );

      await buildProcessor(deps).process(buildJob());

      expect(emailProvider.send).toHaveBeenCalledTimes(1);
      expect(deps.executionRepo.markSkippedIfPending).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('suppresses one millisecond before the exact elapsed-time threshold', async () => {
    const now = new Date('2026-10-08T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      const deps = buildDeps();
      const emailProvider = { send: jest.fn() };
      deps.resolver.resolve.mockResolvedValue(emailProvider);
      deps.executionRepo.findById.mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: 'rule-1',
        minIntervalDays: 7,
        status: 'PENDING',
      });
      deps.executionRepo.findLatestSentByReceivableIds.mockResolvedValue(
        new Map([
          [
            'rec-1',
            { sentAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000 + 1) },
          ],
        ]),
      );

      await buildProcessor(deps).process(buildJob());

      expect(deps.executionRepo.markSkippedIfPending).toHaveBeenCalledWith(
        'exec-1',
        'RATE_LIMITED',
      );
      expect(emailProvider.send).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not suppress an automated reminder with a zero-day interval', async () => {
    const now = new Date('2026-10-08T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      const deps = buildDeps();
      const emailProvider = {
        send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
      };
      deps.resolver.resolve.mockResolvedValue(emailProvider);
      deps.executionRepo.findById.mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: 'rule-1',
        minIntervalDays: 0,
        status: 'PENDING',
      });
      deps.executionRepo.findLatestSentByReceivableIds.mockResolvedValue(
        new Map([['rec-1', { sentAt: new Date(now.getTime() + 1) }]]),
      );

      await buildProcessor(deps).process(buildJob());

      expect(emailProvider.send).toHaveBeenCalledTimes(1);
      expect(deps.executionRepo.markSkippedIfPending).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('marks an automated execution FAILED when no legacy interval can be recovered', async () => {
    const deps = buildDeps();
    deps.executionRepo.findById.mockResolvedValue({
      id: 'exec-1',
      organizationId: 'org-1',
      receivableId: 'rec-1',
      reminderRuleId: 'deleted-rule',
      minIntervalDays: null,
      status: 'PENDING',
    });
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    deps.resolver.resolve.mockResolvedValue(emailProvider);

    await buildProcessor(deps).process(buildJob());

    expect(deps.executionRepo.updateSendResult).toHaveBeenCalledWith(
      'exec-1',
      'FAILED',
      null,
      expect.stringContaining('configuration cannot be recovered'),
    );
    expect(emailProvider.send).not.toHaveBeenCalled();
    expect(
      deps.executionRepo.findLatestSentByReceivableIds,
    ).not.toHaveBeenCalled();
  });

  it('aborts an in-flight provider call when its receivable lock lease is lost', async () => {
    let providerStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      providerStarted = resolve;
    });
    const send = jest.fn(
      (
        _to: string,
        _subject: string,
        _html: string,
        _metadata: Record<string, string>,
        _replyTo?: string,
        _fromName?: string,
        options?: { signal?: AbortSignal },
      ) => {
        providerStarted?.();
        return new Promise<{ providerMessageId: string }>((resolve, reject) => {
          options?.signal?.addEventListener(
            'abort',
            () => reject(new Error('provider send aborted')),
            { once: true },
          );
          setTimeout(() => resolve({ providerMessageId: 'msg-1' }), 0);
        });
      },
    );
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue({ send });
    deps.emailQueue.runWithReceivableDeliveryLock.mockImplementation(
      async (_organizationId, _receivableId, operation) => {
        const controller = new AbortController();
        const result = operation(controller.signal);
        await started;
        controller.abort(new Error('reminder delivery lock lease lost'));
        return {
          acquired: true,
          value: await result,
          leaseLost: true,
        };
      },
    );

    await expect(buildProcessor(deps).process(buildJob())).rejects.toThrow(
      'provider send aborted',
    );

    expect(send.mock.calls[0][6]?.signal?.aborted).toBe(true);
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
  });

  it('recovers a legacy interval from the original rule before rate limiting', async () => {
    const deps = buildDeps();
    const now = new Date('2026-10-08T12:00:00.000Z');
    jest.useFakeTimers().setSystemTime(now);
    try {
      deps.executionRepo.findById.mockResolvedValue({
        id: 'exec-1',
        organizationId: 'org-1',
        receivableId: 'rec-1',
        reminderRuleId: 'rule-1',
        minIntervalDays: null,
        status: 'PENDING',
      });
      deps.executionRepo.recoverMinIntervalDays.mockResolvedValue(7);
      deps.executionRepo.findLatestSentByReceivableIds.mockResolvedValue(
        new Map([
          [
            'rec-1',
            { sentAt: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000 + 1) },
          ],
        ]),
      );

      await buildProcessor(deps).process(buildJob());

      expect(deps.executionRepo.recoverMinIntervalDays).toHaveBeenCalledWith(
        'exec-1',
      );
      expect(deps.executionRepo.markSkippedIfPending).toHaveBeenCalledWith(
        'exec-1',
        'RATE_LIMITED',
      );
      expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('rechecks execution status after acquiring the receivable lock', async () => {
    const deps = buildDeps();
    deps.executionRepo.findById.mockResolvedValue({
      id: 'exec-1',
      organizationId: 'org-1',
      receivableId: 'rec-1',
      reminderRuleId: null,
      minIntervalDays: null,
      status: 'SENT',
    });
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    deps.resolver.resolve.mockResolvedValue(emailProvider);

    await buildProcessor(deps).process(buildJob());

    expect(deps.executionRepo.findById).toHaveBeenCalledWith('exec-1');
    expect(emailProvider.send).not.toHaveBeenCalled();
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
  });

  it('throws for BullMQ retry when it cannot acquire the receivable lock', async () => {
    const deps = buildDeps();
    deps.emailQueue.runWithReceivableDeliveryLock.mockResolvedValue({
      acquired: false,
    });
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    deps.resolver.resolve.mockResolvedValue(emailProvider);

    await expect(buildProcessor(deps).process(buildJob())).rejects.toThrow(
      'Could not acquire reminder delivery lock',
    );
    expect(emailProvider.send).not.toHaveBeenCalled();
    expect(deps.executionRepo.markSkippedIfPending).not.toHaveBeenCalled();
  });

  it('passes the job fromName through to the provider (issue #96)', async () => {
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue(emailProvider);
    const processor = buildProcessor(deps);

    await processor.process(buildJob({ fromName: 'Công ty ABC (qua Casso)' }));

    expect(emailProvider.send).toHaveBeenCalledWith(
      'customer@example.com',
      'Payment reminder',
      '<p>Due</p>',
      { reminderExecutionId: 'exec-1' },
      'owner@example.com',
      'Công ty ABC (qua Casso)',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        idempotencyKey: expect.stringMatching(/^reminder-/),
      }),
    );
  });

  it('skips sending when a previous attempt already recorded SENT', async () => {
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' }),
    };
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue(emailProvider);
    deps.executionRepo.findById.mockResolvedValue({
      id: 'exec-1',
      organizationId: 'org-1',
      receivableId: 'rec-1',
      reminderRuleId: null,
      minIntervalDays: null,
      status: 'SENT',
    });
    const processor = buildProcessor(deps);

    await processor.process(buildJob());

    expect(emailProvider.send).not.toHaveBeenCalled();
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
  });

  it('records FAILED only after the final retry', async () => {
    const deps = buildDeps();
    const processor = buildProcessor(deps);

    await processor.onFailed(buildJob({ attemptsMade: 2, attempts: 3 }));
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    expect(deps.metrics.incrementBullmqJobFailed).toHaveBeenCalledWith(
      'email-queue',
    );

    await processor.onFailed(buildJob({ attemptsMade: 3, attempts: 3 }));
    expect(deps.executionRepo.updateSendResult).toHaveBeenCalledWith(
      'exec-1',
      'FAILED',
      null,
    );

    await processor.onFailed({
      ...buildJob({ attemptsMade: 3, attempts: 3 }),
      name: 'send-auth-email',
    });
    expect(deps.metrics.incrementBullmqJobFailed).toHaveBeenCalledTimes(3);
    expect(deps.requestIdStore.run).toHaveBeenCalledWith(
      'bullmq:exec-1',
      expect.any(Function),
    );
  });

  it('skips stale final-failure events after another recovery already moved the job', async () => {
    const deps = buildDeps();
    deps.emailQueue.isReminderJobFailureCurrent.mockResolvedValue(false);

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3 }),
    );

    expect(deps.emailQueue.runWithReminderDeliveryLock).toHaveBeenCalledWith(
      'exec-1',
      expect.any(Function),
      expect.any(Number),
    );
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    expect(deps.emailQueue.add).not.toHaveBeenCalled();
  });

  it('defers failure side effects when another recovery holds the execution lock', async () => {
    const deps = buildDeps();
    deps.emailQueue.runWithReminderDeliveryLock.mockResolvedValue({
      acquired: false,
    });

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3 }),
    );

    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    expect(deps.emailQueue.add).not.toHaveBeenCalled();
  });
});

describe('EmailQueueProcessor — provider resolution', () => {
  it('sends a weekly collection report through the organization provider', async () => {
    const deps = buildDeps();
    const emailProvider = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'report-msg-1' }),
    };
    deps.resolver.resolve.mockResolvedValue(emailProvider);

    await buildProcessor(deps).process({
      name: 'send-weekly-collection-report',
      id: 'weekly-report-org-1-user-1',
      data: {
        organizationId: 'org-1',
        reportId: 'report-1',
        to: 'finance@example.com',
        subject: 'Báo cáo thu hồi tuần 07/12/2026',
        html: '<p>Report</p>',
        text: 'Report',
      },
    } as any);

    expect(deps.resolver.resolve).toHaveBeenCalledWith('org-1');
    expect(emailProvider.send).toHaveBeenCalledWith(
      'finance@example.com',
      'Báo cáo thu hồi tuần 07/12/2026',
      '<p>Report</p>',
      { weeklyCollectionReportId: 'report-1' },
      undefined,
      undefined,
      { text: 'Report' },
    );
  });

  it('resolves the adapter per organization via IEmailProviderResolver', async () => {
    const deps = buildDeps();
    const orgAdapter = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'smtp-msg-1' }),
    };
    deps.resolver.resolve.mockResolvedValue(orgAdapter);

    await buildProcessor(deps).process(buildJob());

    expect(deps.resolver.resolve).toHaveBeenCalledWith('org-1', undefined);
    expect(orgAdapter.send).toHaveBeenCalled();
  });

  it('on SMTP exhaustion flips CONNECTED to FAILED, warns via Resend, and requeues the reminder', async () => {
    const deps = buildDeps();
    const warningAdapter = {
      send: jest.fn().mockResolvedValue({ providerMessageId: 'warn-1' }),
    };
    deps.resolver.resolve.mockImplementation(
      (_organizationId: string, forceProvider?: 'RESEND') =>
        forceProvider === 'RESEND' ? warningAdapter : { send: jest.fn() },
    );
    deps.smtpConfigRepo.findByOrganizationId.mockResolvedValue({
      id: 'smtp-1',
      status: SmtpConfigStatus.CONNECTED,
      organizationId: 'org-1',
      isConnected: jest.fn().mockReturnValue(true),
      markFailed: jest.fn().mockReturnValue({
        status: SmtpConfigStatus.FAILED,
        organizationId: 'org-1',
      }),
    });

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3 }),
    );

    expect(deps.membershipRepo.findOwnerByOrganization).toHaveBeenCalledWith(
      'org-1',
    );
    expect(deps.userRepo.findById).toHaveBeenCalledWith('owner-1');
    expect(warningAdapter.send).toHaveBeenCalledWith(
      'owner@congtyb.vn',
      expect.any(String),
      expect.stringContaining('cid:casso-ar-logo'),
      { emailType: 'SMTP_CONNECTION_FAILED_WARNING' },
      undefined,
      undefined,
      expect.objectContaining({
        text: expect.any(String),
        attachments: [expect.objectContaining({ contentId: 'casso-ar-logo' })],
      }),
    );
    const warningCall = warningAdapter.send.mock.calls[0];
    expect(warningCall[2]).toContain('cid:casso-ar-logo');
    expect(warningCall[6]).toEqual({
      text: expect.any(String),
      attachments: [expect.objectContaining({ contentId: 'casso-ar-logo' })],
    });
    expect(deps.smtpConfigRepo.markFailedIfVersionMatches).toHaveBeenCalledWith(
      expect.objectContaining({ status: SmtpConfigStatus.FAILED }),
    );
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    expect(deps.emailQueue.add).toHaveBeenCalledWith(
      'send-reminder-email',
      expect.objectContaining({
        reminderExecutionId: 'exec-1',
        forceProvider: 'RESEND',
      }),
      expect.objectContaining({ jobId: 'exec-1-resend-fallback' }),
    );
    expect(deps.emailQueue.add.mock.invocationCallOrder[0]).toBeLessThan(
      deps.membershipRepo.findOwnerByOrganization.mock.invocationCallOrder[0],
    );
  });

  it('emits SMTP_CONFIG_FAILED with the org and config id when the SMTP config transitions to FAILED', async () => {
    const deps = buildDeps();
    deps.smtpConfigRepo.findByOrganizationId.mockResolvedValue({
      id: 'smtp-1',
      organizationId: 'org-1',
      isConnected: () => true,
      markFailed: () => ({
        id: 'smtp-1',
        organizationId: 'org-1',
        status: 'FAILED',
      }),
    });
    deps.smtpConfigRepo.markFailedIfVersionMatches.mockResolvedValue(true);
    const processor = buildProcessor(deps);

    await processor.onFailed(buildJob({ attemptsMade: 3, attempts: 3 }));

    expect(deps.eventEmitter.emit).toHaveBeenCalledWith('smtp-config.failed', {
      organizationId: 'org-1',
      smtpConfigId: 'smtp-1',
    });
  });

  it('still rescues the reminder via the Resend fallback (but skips the warning) when another concurrent job already won the SMTP transition', async () => {
    // Regression test: two reminder jobs for the same org exhausting SMTP
    // retries at the same time must never both silently drop their reminder.
    // Only the job that actually performs the CONNECTED -> FAILED transition
    // sends the one-time warning; every affected reminder — winner and loser
    // of the race alike — must still be requeued through Resend.
    const deps = buildDeps();
    const warningAdapter = { send: jest.fn() };
    deps.resolver.resolve.mockResolvedValue(warningAdapter);
    deps.smtpConfigRepo.findByOrganizationId.mockResolvedValue({
      status: SmtpConfigStatus.CONNECTED,
      organizationId: 'org-1',
      isConnected: jest.fn().mockReturnValue(true),
      markFailed: jest.fn().mockReturnValue({
        status: SmtpConfigStatus.FAILED,
        organizationId: 'org-1',
      }),
    });
    deps.smtpConfigRepo.markFailedIfVersionMatches.mockResolvedValue(false);

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3 }),
    );

    expect(warningAdapter.send).not.toHaveBeenCalled();
    expect(deps.executionRepo.updateSendResult).not.toHaveBeenCalled();
    expect(deps.emailQueue.add).toHaveBeenCalledWith(
      'send-reminder-email',
      expect.objectContaining({
        reminderExecutionId: 'exec-1',
        forceProvider: 'RESEND',
      }),
      expect.objectContaining({ jobId: 'exec-1-resend-fallback' }),
    );
  });

  it('on final exhaustion of a forced Resend retry marks the execution FAILED', async () => {
    const deps = buildDeps();

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3, forceProvider: 'RESEND' }),
    );

    expect(deps.executionRepo.updateSendResult).toHaveBeenCalledWith(
      'exec-1',
      'FAILED',
      null,
    );
    expect(deps.emailQueue.add).not.toHaveBeenCalled();
    expect(deps.smtpConfigRepo.findByOrganizationId).not.toHaveBeenCalled();
  });

  it('on final exhaustion with no SMTP config keeps the existing FAILED behavior', async () => {
    const deps = buildDeps();

    await buildProcessor(deps).onFailed(
      buildJob({ attemptsMade: 3, attempts: 3 }),
    );

    expect(deps.executionRepo.updateSendResult).toHaveBeenCalledWith(
      'exec-1',
      'FAILED',
      null,
    );
    expect(deps.emailQueue.add).not.toHaveBeenCalled();
  });

  it('reads attachment refs from storage, marks cid-referenced ones inline, and passes them to adapter.send', async () => {
    const send = jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' });
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue({ send });
    deps.storage.exists.mockResolvedValue(true);
    deps.storage.read.mockResolvedValue(Buffer.from('file-bytes'));
    const processor = buildProcessor(deps);

    const job = {
      id: 'job-1',
      name: 'send-reminder-email',
      data: {
        reminderExecutionId: 'exec-1',
        receivableId: 'rec-1',
        organizationId: 'org-1',
        to: 'a@b.com',
        subject: 'Hi',
        html: '<p><img src="cid:logo.png"></p>',
        attachmentRefs: [
          {
            storageKey: 'org-1/tpl-1/uuid1.png',
            filename: 'logo.png',
            mimeType: 'image/png',
          },
          {
            storageKey: 'org-1/tpl-1/uuid2.pdf',
            filename: 'invoice.pdf',
            mimeType: 'application/pdf',
          },
        ],
      },
      opts: { attempts: 3 },
      attemptsMade: 0,
    } as any;

    await processor.process(job);

    expect(send).toHaveBeenCalledWith(
      'a@b.com',
      'Hi',
      '<p><img src="cid:logo.png"></p>',
      { reminderExecutionId: 'exec-1' },
      undefined,
      undefined,
      expect.objectContaining({
        attachments: [
          {
            filename: 'logo.png',
            content: Buffer.from('file-bytes').toString('base64'),
            contentId: 'logo.png',
            contentType: 'image/png',
          },
          {
            filename: 'invoice.pdf',
            content: Buffer.from('file-bytes').toString('base64'),
            contentType: 'application/pdf',
          },
        ],
        signal: expect.any(AbortSignal),
        idempotencyKey: expect.stringMatching(/^reminder-/),
      }),
    );
  });

  it('skips a referenced attachment that no longer exists on disk instead of failing the send', async () => {
    const send = jest.fn().mockResolvedValue({ providerMessageId: 'msg-1' });
    const deps = buildDeps();
    deps.resolver.resolve.mockResolvedValue({ send });
    deps.storage.exists.mockResolvedValue(false);
    const processor = buildProcessor(deps);

    const job = {
      id: 'job-1',
      name: 'send-reminder-email',
      data: {
        reminderExecutionId: 'exec-1',
        receivableId: 'rec-1',
        organizationId: 'org-1',
        to: 'a@b.com',
        subject: 'Hi',
        html: '<p>hi</p>',
        attachmentRefs: [
          {
            storageKey: 'org-1/tpl-1/uuid1.png',
            filename: 'deleted.png',
            mimeType: 'image/png',
          },
        ],
      },
      opts: { attempts: 3 },
      attemptsMade: 0,
    } as any;

    await processor.process(job);

    expect(deps.storage.read).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      'a@b.com',
      'Hi',
      '<p>hi</p>',
      { reminderExecutionId: 'exec-1' },
      undefined,
      undefined,
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        idempotencyKey: expect.stringMatching(/^reminder-/),
      }),
    );
  });
});
