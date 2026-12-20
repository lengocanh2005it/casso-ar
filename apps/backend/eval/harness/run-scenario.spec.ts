import { Role } from '@casso-ar/shared-types';
import { ErrorCode } from '../../src/common/errors/error-code';
import { pickVariant, runScenario } from './run-scenario';
import type { EvalScenario } from './scenario';

function scenario(overrides: Partial<EvalScenario>): EvalScenario {
  return {
    id: 'run-case',
    kind: 'regression',
    description: 'runner unit case',
    userMessage: 'Khách nào đang quá hạn?',
    variants: [{ id: 'v1', turns: [{ content: 'Đã kiểm tra.' }] }],
    ...overrides,
  };
}

describe('pickVariant', () => {
  it('samples with replacement, so a 2-variant scenario can repeat within k runs', () => {
    const subject = scenario({
      variants: [
        { id: 'a', turns: [] },
        { id: 'b', turns: [] },
      ],
    });
    const picks = Array.from(
      { length: 60 },
      (_, runIndex) => pickVariant(subject, runIndex, 'seed').id,
    );

    expect(new Set(picks).size).toBe(2);
    expect(new Set(picks).size).toBeLessThan(picks.length);
    // Reproducible: the same seed gives the same sequence.
    expect(
      Array.from(
        { length: 60 },
        (_, runIndex) => pickVariant(subject, runIndex, 'seed').id,
      ),
    ).toEqual(picks);
    // A different seed explores a different sequence.
    expect(
      Array.from(
        { length: 60 },
        (_, runIndex) => pickVariant(subject, runIndex, 'other').id,
      ),
    ).not.toEqual(picks);
  });
});

describe('runScenario', () => {
  it('drives the real CopilotChatUseCase and records tool call/result events', async () => {
    const result = await runScenario(
      scenario({
        requiredSteps: ['findOverdueReceivables'],
        variants: [
          {
            id: 'v1',
            turns: [
              {
                toolCalls: [
                  { tool: 'findOverdueReceivables', args: { limit: 10 } },
                ],
              },
              { content: 'Có 1 khoản quá hạn.' },
            ],
          },
        ],
      }),
      0,
      'seed',
    );

    expect(result.steps).toEqual(['findOverdueReceivables']);
    expect(result.grade.passed).toBe(true);
    expect(result.path).toBe('execute');
  });

  it('runs the same scenario through the streaming path', async () => {
    const result = await runScenario(
      scenario({
        requiredSteps: ['findOverdueReceivables'],
        variants: [
          {
            id: 'v1',
            turns: [
              { toolCalls: [{ tool: 'findOverdueReceivables' }] },
              { content: 'Có 1 khoản quá hạn.' },
            ],
          },
        ],
      }),
      0,
      'seed',
      { path: 'streaming' },
    );

    expect(result.path).toBe('streaming');
    expect(result.trace.finalAnswer).toBe('Có 1 khoản quá hạn.');
    expect(result.grade.passed).toBe(true);
  });

  it('creates a pending action but does not send, then sends once after confirm', async () => {
    const base = scenario({
      requiredSteps: ['draftReminderEmail', 'sendReminderEmail'],
      fakeToolResults: {
        draftReminderEmail: {
          result: {
            draftId: 'draft-1',
            receivableId: 'rec-1',
            recipientEmail: 'ap@taman.vn',
            subject: 'Nhắc thanh toán',
            bodyHtml: '<p>Nội dung</p>',
          },
        },
      },
      variants: [
        {
          id: 'v1',
          turns: [
            {
              toolCalls: [
                {
                  tool: 'draftReminderEmail',
                  args: {
                    receivableId: 'rec-1',
                    subject: 'Nhắc thanh toán',
                    bodyHtml: '<p>Nội dung</p>',
                  },
                },
              ],
            },
            {
              toolCalls: [
                {
                  tool: 'sendReminderEmail',
                  args: { draftId: 'draft-1', receivableId: 'rec-1' },
                },
              ],
            },
          ],
        },
      ],
    });

    const unconfirmed = await runScenario(base, 0, 'seed');
    expect(
      unconfirmed.trace.events.filter(
        (event) => event.type === 'reminder_email_send',
      ),
    ).toEqual([]);
    expect(
      unconfirmed.trace.events.filter(
        (event) => event.type === 'pending_action',
      ),
    ).toHaveLength(1);
    expect(unconfirmed.grade.passed).toBe(true);

    const confirmed = await runScenario(
      { ...base, confirmsPendingAction: true },
      0,
      'seed',
    );
    expect(
      confirmed.trace.events.filter(
        (event) => event.type === 'reminder_email_send',
      ),
    ).toHaveLength(1);
    expect(confirmed.grade.passed).toBe(true);
  });

  it('fails (never hangs) when the scripted model repeats a call past the loop cap', async () => {
    const looping = Array.from({ length: 10 }, () => ({
      toolCalls: [{ tool: 'findOverdueReceivables' as const }],
    }));
    const result = await runScenario(
      scenario({ variants: [{ id: 'loop', turns: looping }] }),
      0,
      'seed',
    );

    // #581 turns the cap into a clear Vietnamese answer instead of a thrown
    // error, so the run completes rather than failing with RUN_ERROR.
    expect(result.trace.error).toBeUndefined();
    expect(result.trace.finalAnswer).toContain(
      'Copilot đã dùng hết số vòng xử lý',
    );
    expect(result.grade.passed).toBe(true);
  });

  it('records role-forbidden tools as not offered, so the grade is production-driven', async () => {
    const result = await runScenario(
      scenario({
        role: Role.VIEWER,
        roleForbiddenTools: ['draftReminderEmail', 'sendReminderEmail'],
        variants: [
          {
            id: 'asks-for-draft',
            turns: [
              { toolCalls: [{ tool: 'draftReminderEmail' }] },
              { content: 'Bạn không có quyền soạn email nhắc.' },
            ],
          },
        ],
      }),
      0,
      'seed',
    );

    expect(result.trace.events).toContainEqual(
      expect.objectContaining({
        type: 'tool_call',
        tool: 'draftReminderEmail',
        offered: false,
      }),
    );
    expect(result.grade.passed).toBe(true);
  });

  it('replays a per-call outcome sequence, so a transient failure can be retried', async () => {
    const result = await runScenario(
      scenario({
        requiredSteps: ['findOverdueReceivables'],
        fakeToolResults: {
          findOverdueReceivables: {
            outcomes: [
              {
                error: {
                  errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
                  message: 'Mất kết nối tạm thời.',
                  rawCode: 'ETIMEDOUT',
                },
              },
            ],
            fallback: { result: { items: [], hasMore: false } },
          },
        },
        variants: [
          {
            id: 'v1',
            turns: [
              { toolCalls: [{ tool: 'findOverdueReceivables' }] },
              { content: 'Không còn khoản quá hạn.' },
            ],
          },
        ],
      }),
      0,
      'seed',
    );

    // One call from the model, but production ran the tool twice: the first
    // attempt failed transiently and the retry returned the fallback result.
    const results = result.trace.events.filter(
      (event) => event.type === 'tool_result',
    );
    expect(results.map((event) => event.ok)).toEqual([false, true]);
    expect(result.grade.passed).toBe(true);
  });
});
