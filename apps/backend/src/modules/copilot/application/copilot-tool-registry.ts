import { Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';

export interface CopilotJsonSchema {
  type: 'object';
  additionalProperties?: boolean;
  properties: Record<string, unknown>;
  required: string[];
}

export interface CopilotToolDefinition {
  name: string;
  description: string;
  inputSchema: CopilotJsonSchema;
  requiresReminderPermission: boolean;
  requiresPaymentAllocatePermission?: boolean;
  // True only for read tools: the agent loop may retry them on a transient
  // failure, never a tool with a side effect. Omitted means not retryable,
  // which is the safe default for anything with a write.
  retryable?: boolean;
}

export interface OpenAiToolShape {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: CopilotJsonSchema;
  };
}

@Injectable()
export class CopilotToolRegistry {
  static readonly SAFE_TOOL_NAMES = [
    'getReceivableSummary',
    'getCollectionActivityTimeline',
    'getPaymentHistory',
    'findOverdueReceivables',
    'rankReceivablesByRisk',
    'flagUnusualPaymentPatterns',
    'getCashFlowSnapshot',
    'getExceptionQueueItems',
    'getReceivableCombinationSuggestions',
    'draftReminderEmail',
    'prepareBatchReminderDrafts',
    'sendReminderEmail',
  ] as const;

  private readonly tools = new Map<string, CopilotToolDefinition>();

  register(tool: CopilotToolDefinition): void {
    if (
      !CopilotToolRegistry.SAFE_TOOL_NAMES.some((name) => name === tool.name)
    ) {
      throw new AppError(
        ErrorCode.INTERNAL_SERVER_ERROR,
        `Tool "${tool.name}" is not in the Copilot safe tool allowlist (${CopilotToolRegistry.SAFE_TOOL_NAMES.join(', ')}).`,
      );
    }
    this.tools.set(tool.name, tool);
  }

  getTools(
    canSendReminders: boolean,
    canAllocatePayments: boolean,
  ): OpenAiToolShape[] {
    return Array.from(this.tools.values())
      .filter(
        (tool) =>
          (canSendReminders || !tool.requiresReminderPermission) &&
          (canAllocatePayments || !tool.requiresPaymentAllocatePermission),
      )
      .map((tool) => ({
        type: 'function' as const,
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      }));
  }

  // A read tool may be retried on a transient failure; a write tool may not.
  // Absent for an unknown name, so nothing unregistered is ever retried.
  isRetryable(name: string): boolean {
    return this.getDefinition(name)?.retryable === true;
  }

  isWriteTool(name: string): boolean {
    return this.getDefinition(name)?.retryable === false;
  }

  // The subset of names that write (or propose a write), e.g. for the eval's
  // adversarial guard. Derived from the same definitions as isWriteTool.
  writeToolNames(
    names: readonly string[] = [...this.tools.keys()],
  ): ReadonlySet<string> {
    return new Set(names.filter((name) => this.isWriteTool(name)));
  }

  private getDefinition(name: string): CopilotToolDefinition | undefined {
    return this.tools.get(name);
  }
}
