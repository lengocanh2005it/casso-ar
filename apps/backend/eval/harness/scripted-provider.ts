import type {
  AIChatCompletionResult,
  AIChatMessage,
  AIStreamChunk,
  AIToolCall,
  AIToolSpec,
  CreateChatCompletionOptions,
  IAIChatProvider,
} from '../../src/common/ai/ai-chat-provider.port';
import type { EvalTurn } from './scenario';

export interface RecordedModelCall {
  messages: AIChatMessage[];
  // Exactly what production passed to getTools for this call: the RBAC
  // decision the grader checks for every role-forbidden tool.
  toolNames: string[];
}

// Replays a scenario's scripted turns in order. It is a real
// IAIChatProvider implementation, so the production CopilotChatUseCase loop
// runs unmodified against it; only the model is faked, never the agent.
export class ScriptedChatProvider implements IAIChatProvider {
  readonly calls: RecordedModelCall[] = [];
  private turnIndex = 0;

  constructor(
    private readonly turns: EvalTurn[],
    private readonly onToolCall?: (
      call: { id: string; tool: string; args: Record<string, unknown> },
      offered: boolean,
    ) => void,
  ) {}

  async createChatCompletion(
    messages: AIChatMessage[],
    tools: AIToolSpec[],
    _options?: CreateChatCompletionOptions,
  ): Promise<AIChatCompletionResult> {
    const turn = this.nextTurn(messages, tools);
    return {
      content: turn.content ?? null,
      toolCalls: this.toToolCalls(turn),
      inputTokens: null,
      outputTokens: null,
    };
  }

  async *streamChatCompletion(
    messages: AIChatMessage[],
    tools: AIToolSpec[],
    _options?: CreateChatCompletionOptions,
  ): AsyncIterable<AIStreamChunk> {
    const turn = this.nextTurn(messages, tools);
    if (turn.content) {
      yield {
        contentDelta: turn.content,
        toolCalls: null,
        inputTokens: null,
        outputTokens: null,
      };
    }
    yield {
      contentDelta: null,
      toolCalls: this.toToolCalls(turn),
      inputTokens: null,
      outputTokens: null,
    };
  }

  private toToolCalls(turn: EvalTurn): AIToolCall[] {
    const offeredNames = new Set(
      this.calls[this.calls.length - 1]?.toolNames ?? [],
    );
    return (turn.toolCalls ?? []).map((call, index) => {
      const args = call.args ?? {};
      // Fired as the model emits the call, before the use case runs it, so
      // the trace still sees a call the use case rejects or intercepts.
      const id = `eval-call-${this.calls.length}-${index + 1}`;
      this.onToolCall?.(
        { id, tool: call.tool, args },
        offeredNames.has(call.tool),
      );
      return {
        id,
        name: call.tool,
        arguments: args,
      };
    });
  }

  private nextTurn(messages: AIChatMessage[], tools: AIToolSpec[]): EvalTurn {
    this.calls.push({
      messages: [...messages],
      toolNames: tools.map((tool) => tool.name),
    });
    const turn = this.turns[this.turnIndex];
    if (!turn) {
      throw new Error(
        `Scripted model ran out of turns after ${this.turnIndex} call(s)`,
      );
    }
    this.turnIndex += 1;
    return turn;
  }

  // Every tool name production advertised across the whole run.
  offeredToolNames(): Set<string> {
    return new Set(this.calls.flatMap((call) => call.toolNames));
  }
}
