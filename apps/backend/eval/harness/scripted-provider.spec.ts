import type {
  AIChatMessage,
  AIToolSpec,
} from '../../src/common/ai/ai-chat-provider.port';
import type { EvalTurn } from './scenario';
import { ScriptedChatProvider } from './scripted-provider';

const tools: AIToolSpec[] = [];

describe('ScriptedChatProvider', () => {
  it('replays turns in order and records the messages it saw', async () => {
    const turns: EvalTurn[] = [
      {
        content: null,
        toolCalls: [{ tool: 'findOverdueReceivables', args: { limit: 5 } }],
      },
      { content: 'Có 1 khoản quá hạn.' },
    ];
    const provider = new ScriptedChatProvider(turns);

    const first = await provider.createChatCompletion(
      [{ role: 'user', content: 'Công nợ Alpha?' }],
      tools,
    );
    const second = await provider.createChatCompletion(
      [{ role: 'user', content: 'Công nợ Alpha?' }],
      tools,
    );

    expect(first.content).toBeNull();
    expect(first.toolCalls).toEqual([
      {
        id: 'eval-call-1-1',
        name: 'findOverdueReceivables',
        arguments: { limit: 5 },
      },
    ]);
    expect(second.content).toBe('Có 1 khoản quá hạn.');
    expect(second.toolCalls).toEqual([]);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[0].toolNames).toEqual([]);
  });

  it('reports the advertised tool names to the scenario, so RBAC is observable', async () => {
    const provider = new ScriptedChatProvider([{ content: 'ok' }]);
    await provider.createChatCompletion(
      [],
      [
        { name: 'draftReminderEmail', description: '', parameters: {} },
        { name: 'sendReminderEmail', description: '', parameters: {} },
      ],
    );

    expect(provider.calls[0].toolNames.sort()).toEqual([
      'draftReminderEmail',
      'sendReminderEmail',
    ]);
  });

  it('fails loudly when the script runs out instead of looping forever', async () => {
    const provider = new ScriptedChatProvider([]);
    await expect(
      provider.createChatCompletion([{ role: 'user', content: 'hi' }], tools),
    ).rejects.toThrow(/script/i);
  });

  it('streams the same turn as deltas plus a final tool-call chunk', async () => {
    const provider = new ScriptedChatProvider([
      {
        content: 'Xin chào',
        toolCalls: [
          { tool: 'getReceivableSummary', args: { customerId: 'c1' } },
        ],
      },
    ]);
    const chunks: unknown[] = [];
    for await (const chunk of provider.streamChatCompletion(
      [] as AIChatMessage[],
      tools,
    )) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual([
      {
        contentDelta: 'Xin chào',
        toolCalls: null,
        inputTokens: null,
        outputTokens: null,
      },
      {
        contentDelta: null,
        toolCalls: [
          {
            id: 'eval-call-1-1',
            name: 'getReceivableSummary',
            arguments: { customerId: 'c1' },
          },
        ],
        inputTokens: null,
        outputTokens: null,
      },
    ]);
  });
});
