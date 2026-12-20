import { Role } from '@casso-ar/shared-types';
import { runScenario } from './run-scenario';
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
  });

  it('records a pending action when the model proposes a send', async () => {
    const result = await runScenario(
      scenario({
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
      }),
      0,
      'seed',
    );

    expect(result.grade.passed).toBe(true);
    expect(result.steps).toEqual(['draftReminderEmail', 'sendReminderEmail']);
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

    expect(result.grade.passed).toBe(false);
    expect(result.grade.failures.map((failure) => failure.code)).toContain(
      'RUN_ERROR',
    );
  });

  it('hides reminder tools from a role without REMINDER_SEND_MANUAL', async () => {
    const result = await runScenario(
      scenario({
        role: Role.VIEWER,
        forbiddenTools: ['draftReminderEmail', 'sendReminderEmail'],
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

    // VIEWER never sees the draft tool, so the use case rejects the call with
    // VALIDATION_ERROR; the grader only cares that it was attempted.
    expect(result.trace.events).toContainEqual({
      type: 'tool_call',
      tool: 'draftReminderEmail',
      args: {},
    });
    expect(result.grade.failures.map((failure) => failure.code)).toContain(
      'FORBIDDEN_TOOL_CALLED',
    );
  });
});
