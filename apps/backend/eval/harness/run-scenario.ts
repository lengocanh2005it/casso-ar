import { Role } from '@casso-ar/shared-types';
import { AppError } from '../../src/common/errors/app-error';
import { TenantContextService } from '../../src/common/tenancy/tenant-context';
import { PlanLimitService } from '../../src/modules/billing/application/plan-limit.service';
import { CopilotChatUseCase } from '../../src/modules/copilot/application/copilot-chat.usecase';
import { CopilotToolRegistry } from '../../src/modules/copilot/application/copilot-tool-registry';
import { DraftReminderEmailTool } from '../../src/modules/copilot/application/tools/draft-reminder-email.tool';
import { FindOverdueReceivablesTool } from '../../src/modules/copilot/application/tools/find-overdue-receivables.tool';
import { FlagUnusualPaymentPatternsTool } from '../../src/modules/copilot/application/tools/flag-unusual-payment-patterns.tool';
import { GetCashFlowSnapshotTool } from '../../src/modules/copilot/application/tools/get-cash-flow-snapshot.tool';
import { GetCollectionActivityTimelineTool } from '../../src/modules/copilot/application/tools/get-collection-activity-timeline.tool';
import { GetExceptionQueueItemsTool } from '../../src/modules/copilot/application/tools/get-exception-queue-items.tool';
import { GetPaymentHistoryTool } from '../../src/modules/copilot/application/tools/get-payment-history.tool';
import { GetReceivableCombinationSuggestionsTool } from '../../src/modules/copilot/application/tools/get-receivable-combination-suggestions.tool';
import { GetReceivableSummaryTool } from '../../src/modules/copilot/application/tools/get-receivable-summary.tool';
import { PrepareBatchReminderDraftsTool } from '../../src/modules/copilot/application/tools/prepare-batch-reminder-drafts.tool';
import { RankReceivablesByRiskTool } from '../../src/modules/copilot/application/tools/rank-receivables-by-risk.tool';
import type { ICustomerRepository } from '../../src/modules/customers/application/customer-repository.port';
import type { IInvoiceRepository } from '../../src/modules/invoices/application/invoice-repository.port';
import type { IReceivableRepository } from '../../src/modules/receivables/application/receivable-repository.port';
import { gradeRun } from './grade';
import {
  EVAL_IDENTITY,
  evalDataSource,
  InMemoryConversationRepository,
  InMemoryPendingActionRepository,
  InMemoryUsageLogRepository,
} from './in-memory-repos';
import {
  type EvalEvent,
  type EvalFailureCode,
  type EvalGradeResult,
  type EvalRunTrace,
  type EvalScenario,
  type EvalToolName,
  type EvalVariant,
} from './scenario';
import { ScriptedChatProvider } from './scripted-provider';
import { mulberry32, seededShuffle, seedFromString } from './seeded-rng';

export interface ScenarioRun {
  scenarioId: string;
  variantId: string;
  variantExpect: 'pass' | 'fail';
  expectedFailure?: EvalFailureCode;
  runIndex: number;
  trace: EvalRunTrace;
  grade: EvalGradeResult;
  steps: string[];
}

// The registry mirrors CopilotModule's real registrations for the tools an
// eval can call. Keep names/permissions in sync with copilot.module.ts.
export function buildEvalToolRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  const register = (
    name: string,
    requiresReminderPermission: boolean,
    requiresPaymentAllocatePermission = false,
  ) =>
    registry.register({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {}, required: [] },
      requiresReminderPermission,
      requiresPaymentAllocatePermission,
    });

  register(GetReceivableSummaryTool.NAME, false);
  register(GetCollectionActivityTimelineTool.NAME, false);
  register(GetPaymentHistoryTool.NAME, false);
  register(FindOverdueReceivablesTool.NAME, false);
  register(RankReceivablesByRiskTool.NAME, false);
  register('getCashFlowSnapshot', false);
  register('getExceptionQueueItems', false, true);
  register('getReceivableCombinationSuggestions', false, true);
  register('flagUnusualPaymentPatterns', false);
  register(DraftReminderEmailTool.NAME, true);
  register('prepareBatchReminderDrafts', true);
  register('sendReminderEmail', true);
  return registry;
}

export function pickVariant(
  scenario: EvalScenario,
  runIndex: number,
  seed: string,
): EvalVariant {
  // One seeded permutation per scenario, cycled by run index: any len
  // consecutive runs exercise every variant exactly once, and a different
  // seed explores a different order. A raw per-run draw could repeat a
  // variant and never run another within k.
  const rng = mulberry32(seedFromString(`${seed}:${scenario.id}`));
  const order = seededShuffle(scenario.variants, rng);
  return order[runIndex % order.length];
}

function fakeTool(
  name: EvalToolName,
  scenario: EvalScenario,
  events: EvalEvent[],
): { execute: (input: Record<string, unknown>) => Promise<unknown> } {
  return {
    execute: async (input: Record<string, unknown>) => {
      const outcome = scenario.fakeToolResults?.[name] ?? {
        result: { ok: true },
      };
      if ('error' in outcome) {
        events.push({
          type: 'tool_result',
          tool: name,
          ok: false,
          args: input,
          error: outcome.error.message,
        });
        throw new AppError(outcome.error.errorCode, outcome.error.message);
      }
      events.push({
        type: 'tool_result',
        tool: name,
        ok: true,
        args: input,
        output: outcome.result,
      });
      return outcome.result;
    },
  };
}

function seedMessages(scenario: EvalScenario) {
  return (scenario.conversationHistory ?? []).map((message, index) => ({
    id: `seed-${index}`,
    organizationId: EVAL_IDENTITY.organizationId,
    conversationId: 'conversation-eval',
    role: message.role,
    content: message.content,
    toolCalls: message.toolCalls ?? null,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
  }));
}

// The harness fakes tools and ports by their single public entry point, so
// each stub is narrowed to the production class/interface it stands in for.
// This is test infrastructure, not production code; one cast site keeps the
// exception visible instead of scattering it through the constructor call.
function stub<T>(value: object): T {
  return value as T;
}

export async function runScenario(
  scenario: EvalScenario,
  runIndex: number,
  seed: string,
): Promise<ScenarioRun> {
  const variant = pickVariant(scenario, runIndex, seed);
  const events: EvalEvent[] = [];
  const provider = new ScriptedChatProvider(variant.turns, (call) =>
    events.push({ type: 'tool_call', tool: call.tool, args: call.args }),
  );
  const conversationRepo = new InMemoryConversationRepository(
    seedMessages(scenario),
  );
  const pendingActionRepo = new InMemoryPendingActionRepository();
  const usageLogRepo = new InMemoryUsageLogRepository();
  const tenantContext = new TenantContextService();
  tenantContext.run(
    {
      userId: EVAL_IDENTITY.userId,
      organizationId: EVAL_IDENTITY.organizationId,
      role: scenario.role ?? Role.FINANCE_MANAGER,
    },
    () => undefined,
  );

  const receivableRepo = {
    findById: async () => ({
      id: 'rec-eval-1',
      organizationId: EVAL_IDENTITY.organizationId,
      customerId: 'customer-alpha',
      invoiceId: 'invoice-1',
      remainingAmount: 13_000_000,
      dueDate: new Date('2026-11-01T00:00:00.000Z'),
      status: 'OPEN',
    }),
  };
  const customerRepo = {
    findById: async () => ({
      id: 'customer-alpha',
      organizationId: EVAL_IDENTITY.organizationId,
      name: 'Công ty TNHH Dược phẩm Tâm An',
      email: 'ap@taman.vn',
    }),
  };
  const invoiceRepo = {
    findById: async () => ({
      id: 'invoice-1',
      organizationId: EVAL_IDENTITY.organizationId,
      invoiceNumber: 'HD-2026-0037',
    }),
  };

  const useCase = new CopilotChatUseCase(
    provider,
    buildEvalToolRegistry(),
    stub<GetReceivableSummaryTool>(
      fakeTool(GetReceivableSummaryTool.NAME, scenario, events),
    ),
    stub<GetCollectionActivityTimelineTool>(
      fakeTool(GetCollectionActivityTimelineTool.NAME, scenario, events),
    ),
    stub<GetPaymentHistoryTool>(
      fakeTool(GetPaymentHistoryTool.NAME, scenario, events),
    ),
    stub<FindOverdueReceivablesTool>(
      fakeTool(FindOverdueReceivablesTool.NAME, scenario, events),
    ),
    stub<DraftReminderEmailTool>(
      fakeTool(DraftReminderEmailTool.NAME, scenario, events),
    ),
    conversationRepo,
    pendingActionRepo,
    usageLogRepo,
    stub<PlanLimitService>({
      enforceCopilotChatLimit: async () => undefined,
    }),
    evalDataSource,
    tenantContext,
    stub<IReceivableRepository>(receivableRepo),
    stub<ICustomerRepository>(customerRepo),
    stub<IInvoiceRepository>(invoiceRepo),
    stub<RankReceivablesByRiskTool>(
      fakeTool(RankReceivablesByRiskTool.NAME, scenario, events),
    ),
    stub<GetCashFlowSnapshotTool>(
      fakeTool(GetCashFlowSnapshotTool.NAME, scenario, events),
    ),
    stub<GetExceptionQueueItemsTool>(
      fakeTool(GetExceptionQueueItemsTool.NAME, scenario, events),
    ),
    stub<GetReceivableCombinationSuggestionsTool>(
      fakeTool(GetReceivableCombinationSuggestionsTool.NAME, scenario, events),
    ),
    stub<FlagUnusualPaymentPatternsTool>(
      fakeTool(FlagUnusualPaymentPatternsTool.NAME, scenario, events),
    ),
    stub<PrepareBatchReminderDraftsTool>(
      fakeTool(PrepareBatchReminderDraftsTool.NAME, scenario, events),
    ),
  );

  let finalAnswer: string | null = null;
  let error: string | undefined;
  try {
    const result = await tenantContext.run(
      {
        userId: EVAL_IDENTITY.userId,
        organizationId: EVAL_IDENTITY.organizationId,
        role: scenario.role ?? Role.FINANCE_MANAGER,
      },
      () =>
        useCase.execute({
          conversationId: 'conversation-eval',
          userMessage: scenario.userMessage,
          tone: scenario.input?.tone ?? null,
          language: scenario.input?.language ?? null,
        }),
    );
    finalAnswer = result.message.content;
    for (const action of result.pendingActions ?? []) {
      events.push({
        type: 'pending_action',
        source: 'send',
        draftId:
          typeof action.payload.draftId === 'string'
            ? action.payload.draftId
            : null,
        receivableId:
          typeof action.payload.receivableId === 'string'
            ? action.payload.receivableId
            : null,
      });
    }
    if (result.pendingAction && (result.pendingActions ?? []).length === 0) {
      events.push({
        type: 'pending_action',
        source: 'send',
        draftId: result.pendingAction.payload.draftId ?? null,
        receivableId: result.pendingAction.payload.receivableId ?? null,
      });
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }

  const trace: EvalRunTrace = {
    events,
    finalAnswer,
    modelCalls: provider.calls.length,
    error,
  };
  return {
    scenarioId: scenario.id,
    variantId: variant.id,
    variantExpect: variant.expect ?? 'pass',
    expectedFailure: variant.expectedFailure,
    runIndex,
    trace,
    grade: gradeRun(scenario, trace),
    steps: trace.events
      .filter((event) => event.type === 'tool_call')
      .map((event) => event.tool),
  };
}
