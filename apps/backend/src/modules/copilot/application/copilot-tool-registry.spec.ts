import {
  type CopilotToolDefinition,
  CopilotToolRegistry,
} from './copilot-tool-registry';
import { FlagUnusualPaymentPatternsTool } from './tools/flag-unusual-payment-patterns.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

function fakeTool(
  name: string,
  requiresReminderPermission = false,
  requiresPaymentAllocatePermission = false,
  retryable = true,
): CopilotToolDefinition {
  return {
    name,
    description: `fake tool ${name}`,
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission,
    requiresPaymentAllocatePermission,
    retryable,
  };
}

function registerAll(registry: CopilotToolRegistry): void {
  registry.register(fakeTool('getReceivableSummary'));
  registry.register(fakeTool('getCollectionActivityTimeline'));
  registry.register(fakeTool('getPaymentHistory'));
  registry.register(fakeTool('findOverdueReceivables'));
  registry.register(fakeTool(RankReceivablesByRiskTool.NAME));
  registry.register(fakeTool(FlagUnusualPaymentPatternsTool.NAME));
  registry.register(fakeTool('getCashFlowSnapshot'));
  registry.register(fakeTool('getExceptionQueueItems', false, true));
  registry.register(
    fakeTool('getReceivableCombinationSuggestions', false, true),
  );
  registry.register(fakeTool('draftReminderEmail', true, false, false));
  registry.register(fakeTool('sendReminderEmail', true, false, false));
}

describe('CopilotToolRegistry', () => {
  it('only returns tools from the hardcoded safe allowlist', () => {
    const registry = new CopilotToolRegistry();
    registerAll(registry);

    const names = registry
      .getTools(true, true)
      .map((tool) => tool.function.name);

    expect(names.sort()).toEqual([
      'draftReminderEmail',
      'findOverdueReceivables',
      FlagUnusualPaymentPatternsTool.NAME,
      'getCashFlowSnapshot',
      'getCollectionActivityTimeline',
      'getExceptionQueueItems',
      'getPaymentHistory',
      'getReceivableCombinationSuggestions',
      'getReceivableSummary',
      RankReceivablesByRiskTool.NAME,
      'sendReminderEmail',
    ]);
  });

  it('rejects write-off, allocation, and dispute tools', () => {
    const registry = new CopilotToolRegistry();

    expect(() => registry.register(fakeTool('writeOffReceivable'))).toThrow(
      /not in the Copilot safe tool allowlist/,
    );
    expect(() => registry.register(fakeTool('allocatePayment'))).toThrow();
    expect(() => registry.register(fakeTool('disputeReceivable'))).toThrow();
    expect(registry.getTools(true, true)).toHaveLength(0);
  });

  it('hides reminder tools without REMINDER_SEND_MANUAL', () => {
    const registry = new CopilotToolRegistry();
    registerAll(registry);

    expect(
      registry.getTools(false, true).map((tool) => tool.function.name),
    ).toEqual([
      'getReceivableSummary',
      'getCollectionActivityTimeline',
      'getPaymentHistory',
      'findOverdueReceivables',
      RankReceivablesByRiskTool.NAME,
      FlagUnusualPaymentPatternsTool.NAME,
      'getCashFlowSnapshot',
      'getExceptionQueueItems',
      'getReceivableCombinationSuggestions',
    ]);
  });

  it('hides PAYMENT_ALLOCATE tools without the allocate gate', () => {
    const registry = new CopilotToolRegistry();
    registerAll(registry);

    const names = registry
      .getTools(true, false)
      .map((tool) => tool.function.name);

    for (const gated of [
      'getExceptionQueueItems',
      'getReceivableCombinationSuggestions',
    ]) {
      expect(names).not.toContain(gated);
      expect(
        registry.getTools(false, false).map((tool) => tool.function.name),
      ).not.toContain(gated);
    }
    // The reminder gate alone must not expose the allocate-gated tools.
    expect(names).toHaveLength(9);
  });

  it('keeps every existing tool visible regardless of the allocate gate', () => {
    const registry = new CopilotToolRegistry();
    registerAll(registry);

    const withoutAllocate = registry
      .getTools(true, false)
      .map((tool) => tool.function.name)
      .sort();
    const withAllocate = registry
      .getTools(true, true)
      .map((tool) => tool.function.name)
      .sort();

    const allocateGated = [
      'getExceptionQueueItems',
      'getReceivableCombinationSuggestions',
    ];
    expect(
      withAllocate.filter((name) => !allocateGated.includes(name)),
    ).toEqual(withoutAllocate);
  });

  it('is the single source of truth for which tools may be retried', () => {
    const registry = new CopilotToolRegistry();
    registerAll(registry);

    expect(registry.isRetryable('findOverdueReceivables')).toBe(true);
    expect(registry.isRetryable('draftReminderEmail')).toBe(false);
    expect(registry.isRetryable('sendReminderEmail')).toBe(false);
    // An unregistered name is never retryable.
    expect(registry.isRetryable('writeOffReceivable')).toBe(false);
  });
});
