import {
  DraftLanguage,
  DraftTone,
  ReceivableStatus,
} from '@casso-ar/shared-types';
import { CreateGuidedReminderDraftUseCase } from './create-guided-reminder-draft.usecase';
import type { RunWrite } from './run-write';

const memory = (customerId: string | null, content: string) => ({
  id: `m-${content}`,
  organizationId: 'org-1',
  userId: 'user-1',
  customerId,
  content,
  createdAt: new Date(),
  expiresAt: new Date(),
  customerName: customerId && 'Tâm An',
  customerAccessible: true,
});

function setup(
  memories: unknown[] = [],
  reported: Record<string, unknown> = {},
  events?: string[],
) {
  const appendGuidedEvent = jest.fn();
  appendGuidedEvent.mockImplementation(async () => {
    events?.push('write:guided-event');
  });
  const draftTool = {
    execute: jest.fn(
      async (
        _input: unknown,
        _organizationId: unknown,
        _userId: unknown,
        runner?: RunWrite,
        afterWrite?: (
          result: { draftId: string },
          manager: never,
        ) => Promise<void>,
      ) => {
        events?.push(
          'read:draft-receivable',
          'read:draft-customer',
          'read:draft-invoice',
          'read:draft-dispute',
        );
        if (typeof runner !== 'function') return { draftId: 'd-1' };
        return runner(async (manager) => {
          events?.push('write:draft');
          const result = { draftId: 'd-1' };
          await afterWrite?.(result, manager as never);
          return result;
        });
      },
    ),
  };
  let transactionCount = 0;
  const aiProvider = {
    createChatCompletion: jest.fn().mockResolvedValue({
      toolCalls: [
        {
          name: 'recordGuidedDraft',
          arguments: { subject: 'Nhắc', bodyHtml: '<p>x</p>', ...reported },
        },
      ],
      inputTokens: 1,
      outputTokens: 1,
    }),
  };
  const usageLog = { log: jest.fn() };
  const useCase = new CreateGuidedReminderDraftUseCase(
    {
      findById: async () => {
        events?.push('read:conversation');
        return { userId: 'user-1' };
      },
      appendGuidedEvent,
    } as never,
    {
      findCurrentPending: async () => {
        events?.push('read:current-pending');
        return null;
      },
      create: jest.fn(async () => {
        events?.push('write:pending-action');
        return { id: 'pending-1' };
      }),
    } as never,
    {
      findById: async () => {
        events?.push('read:receivable');
        return {
          id: 'r-1',
          organizationId: 'org-1',
          customerId: 'c-1',
          invoiceId: null,
          status: ReceivableStatus.OPEN,
          remainingAmount: 5_000_000,
          dueDate: new Date('2026-12-01'),
        };
      },
    } as never,
    {
      findById: async () => {
        events?.push('read:customer');
        return {
          id: 'c-1',
          organizationId: 'org-1',
          name: 'Tâm An',
          email: 'ap@taman.vn',
        };
      },
    } as never,
    {
      findOpenDispute: async () => {
        events?.push('read:dispute');
        return null;
      },
    } as never,
    {
      findById: async () => {
        events?.push('read:invoice');
        return null;
      },
    } as never,
    aiProvider as never,
    {
      getCurrentUser: () => ({
        userId: 'user-1',
        organizationId: 'org-1',
        role: 'ACCOUNTANT',
      }),
    } as never,
    {
      transaction: async (run: (manager: unknown) => unknown) => {
        transactionCount += 1;
        if (transactionCount === 2) events?.push('draft-transaction-open');
        const result = await run({});
        if (transactionCount === 2) events?.push('draft-transaction-close');
        return result;
      },
    } as never,
    draftTool as never,
    { enforceCopilotGuidedDraftLimit: jest.fn() } as never,
    usageLog as never,
    {
      execute: async () => {
        events?.push('read:memories');
        return memories;
      },
    } as never,
  );
  const run = async (extra: Record<string, unknown> = {}) => {
    await useCase.execute({
      conversationId: 'conversation-1',
      flowId: 'f-1',
      customerId: 'c-1',
      receivableId: 'r-1',
      tone: DraftTone.FIRM,
      language: DraftLanguage.VI,
      ...extra,
    });
    const messages = aiProvider.createChatCompletion.mock.calls[0][0] as Array<{
      role: string;
      content: string;
    }>;
    return {
      system: messages.filter((m) => m.role === 'system').map((m) => m.content),
      facts: JSON.parse(messages.at(-1)?.content ?? '{}'),
    };
  };
  // Giọng điệu/ngôn ngữ đã lưu trong bản nháp và trong từng sự kiện dẫn dắt.
  const stored = () =>
    [
      ...(draftTool.execute.mock.calls as unknown[][]).map(([draft]) => draft),
      ...appendGuidedEvent.mock.calls.map(([event]) => event.guidedEvent),
    ].map((record) => {
      const { tone, language } = record as Record<string, unknown>;
      return { tone, language };
    });
  return { run, usageLog, aiProvider, stored };
}

describe('CreateGuidedReminderDraftUseCase memory', () => {
  it('finishes guided reads before opening the draft transaction', async () => {
    const events: string[] = [];
    await setup([], {}, events).run();

    const transactionIndex = events.indexOf('draft-transaction-open');
    expect(transactionIndex).toBeGreaterThan(0);
    expect(
      events
        .slice(transactionIndex + 1, -1)
        .every((event) => event.startsWith('write:')),
    ).toBe(true);
    expect(events.at(-1)).toBe('draft-transaction-close');
    expect(events.slice(transactionIndex + 1)).toEqual([
      'write:draft',
      'write:pending-action',
      'write:guided-event',
      'write:guided-event',
      'draft-transaction-close',
    ]);
  });

  it('sends the same prompt as before when there is no memory or default info', async () => {
    const { system, facts } = await setup().run();
    expect(system).toHaveLength(1);
    expect(facts).toMatchObject({ tone: 'FIRM', language: 'VI' });
  });

  it('uses general memory and memory of the chosen customer only', async () => {
    const { system } = await setup([
      memory(null, 'Viết ngắn gọn'),
      memory('c-1', 'Gọi là anh Tâm'),
      memory('c-2', 'Gọi là Bình Minh'),
    ]).run();

    expect(system).toHaveLength(2);
    expect(system[1]).toContain('Viết ngắn gọn');
    expect(system[1]).toContain('Gọi là anh Tâm');
    expect(system[1]).not.toContain('Bình Minh');
  });

  it('ranks the organization default below memory and the user choice above it', async () => {
    const { system, facts } = await setup([
      memory(null, 'Luôn dùng giọng thân thiện'),
    ]).run({ organizationDefaultFields: ['tone'] });

    expect(system[1]).toContain('Mặc định của tổ chức');
    expect(system[1]).toContain('FIRM');
    expect(system[2]).toContain('Luôn dùng giọng thân thiện');
    // Phần facts chỉ còn lựa chọn thật của người dùng.
    expect(facts).toMatchObject({ tone: null, language: 'VI' });
  });

  describe('stored tone and language', () => {
    const remembered = [memory(null, 'Luôn viết thân thiện bằng tiếng Anh')];
    const bothDefaults = { organizationDefaultFields: ['tone', 'language'] };
    const reported = { tone: 'FRIENDLY', language: 'EN' };
    const three = (value: unknown) => [value, value, value];

    it('stores what the model wrote when memory overrides the organization default', async () => {
      const t = setup(remembered, reported);
      await t.run(bothDefaults);
      expect(t.stored()).toEqual(three(reported));
      const [, [tool]] = t.aiProvider.createChatCompletion.mock.calls[0];
      expect(tool.parameters.properties).toMatchObject({
        tone: { enum: Object.values(DraftTone) },
        language: { enum: Object.values(DraftLanguage) },
      });
      expect(tool.parameters.required).toEqual(['subject', 'bodyHtml']);
    });

    it('stores the user choice whatever the model reports', async () => {
      const t = setup(remembered, reported);
      await t.run({ organizationDefaultFields: ['language'] });
      expect(t.stored()).toEqual(three({ tone: 'FIRM', language: 'EN' }));
    });

    it.each([
      ['missing', {}],
      ['invalid', { tone: 'ANGRY', language: 7 }],
    ])(
      'falls back to the organization default when the report is %s',
      async (_name, report) => {
        const t = setup(remembered, report);
        await t.run(bothDefaults);
        expect(t.stored()).toEqual(three({ tone: 'FIRM', language: 'VI' }));
      },
    );

    it('changes nothing without memory', async () => {
      const t = setup([], reported);
      await t.run(bothDefaults);
      expect(t.stored()).toEqual(three({ tone: 'FIRM', language: 'VI' }));
      const [, [tool]] = t.aiProvider.createChatCompletion.mock.calls[0];
      expect(Object.keys(tool.parameters.properties)).toEqual([
        'subject',
        'bodyHtml',
      ]);
    });
  });

  it('keeps the prompt version that the plan limit counts', async () => {
    const t = setup();
    await t.run();
    expect(t.usageLog.log).toHaveBeenCalledWith(
      expect.objectContaining({ promptVersion: 'copilot-guided-draft-v1' }),
    );
  });
});
