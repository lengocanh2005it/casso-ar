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
  // 'read' can be retried on a transient failure; 'write' (a side effect or a
  // proposed one) is never retried. Tracking/persistence has its own rules.
  kind: 'read' | 'write';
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
    'saveCopilotMemory',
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

  isRetryable(name: string): boolean {
    return this.getDefinition(name)?.kind === 'read';
  }

  isWriteTool(name: string): boolean {
    return this.getDefinition(name)?.kind === 'write';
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
