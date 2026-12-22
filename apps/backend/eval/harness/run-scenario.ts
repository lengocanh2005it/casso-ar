import {
  PlanId,
  ReceivableStatus,
  Role,
  SubscriptionStatus,
} from '@casso-ar/shared-types';
import { AppError } from '../../src/common/errors/app-error';
import { TenantContextService } from '../../src/common/tenancy/tenant-context';
import { PlanLimitService } from '../../src/modules/billing/application/plan-limit.service';
import { Subscription } from '../../src/modules/billing/domain/subscription';
import { ConfirmPendingActionUseCase } from '../../src/modules/copilot/application/confirm-pending-action.usecase';
import {
  CopilotChatUseCase,
  type CopilotStreamEvent,
} from '../../src/modules/copilot/application/copilot-chat.usecase';
import { ListCopilotMemoriesUseCase } from '../../src/modules/copilot/application/list-copilot-memories.usecase';
import { SaveCopilotMemoryUseCase } from '../../src/modules/copilot/application/save-copilot-memory.usecase';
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
import { SAVE_COPILOT_MEMORY_TOOL_NAME } from '../../src/modules/copilot/application/tools/save-copilot-memory.tool';
import { copilotToolRegistryFactory } from '../../src/modules/copilot/copilot.module';
import type { ICustomerRepository } from '../../src/modules/customers/application/customer-repository.port';
import type { IDisputeRepository } from '../../src/modules/disputes/application/dispute-repository.port';
import type { IEmailTemplateRepository } from '../../src/modules/email-templates/application/email-template-repository.port';
import type { IInvoiceRepository } from '../../src/modules/invoices/application/invoice-repository.port';
import type { EmailService } from '../../src/modules/notifications/application/email.service';
import type { ReminderEmailJob } from '../../src/modules/notifications/application/email-queue.port';
import type { IReceivableRepository } from '../../src/modules/receivables/application/receivable-repository.port';
import type { IReminderExecutionRepository } from '../../src/modules/reminders/application/reminder-execution-repository.port';
import { InMemoryCopilotMemoryRepository } from '../../test/helpers/in-memory-copilot-memory-repository';
import { gradeRun } from './grade';
import {
  EVAL_IDENTITY,
  evalDataSource,
  InMemoryConversationRepository,
  InMemoryDraftRepository,
  InMemoryEmailQueue,
  InMemoryEmailTemplateRepository,
  InMemoryPendingActionRepository,
  InMemoryReminderExecutionRepository,
  InMemorySubscriptionRepository,
  InMemoryUsageLogRepository,
  port,
} from './in-memory-repos';
import type {
  EvalEvent,
  EvalGradeResult,
  EvalPath,
  EvalRunTrace,
  EvalScenario,
  EvalToolName,
  EvalVariant,
} from './scenario';
import { ScriptedChatProvider } from './scripted-provider';
import { mulberry32, seededPick, seedFromString } from './seeded-rng';

export interface ScenarioRun {
  scenarioId: string;
  path: EvalPath;
  variantId: string;
  runIndex: number;
  trace: EvalRunTrace;
  grade: EvalGradeResult;
  steps: string[];
}

function buildSubscription(): Subscription {
  const now = new Date();
  return new Subscription({
    id: 'subscription-eval',
    organizationId: EVAL_IDENTITY.organizationId,
    planId: PlanId.ENTERPRISE,
    receivableMonthlyLimit: 1_000_000,
    bankConnectionLimit: 100,
    copilotChatMonthlyLimit: 1_000_000,
    canUseCustomSmtp: true,
    status: SubscriptionStatus.ACTIVE,
    currentPeriodStart: new Date(now.getFullYear(), now.getMonth(), 1),
    currentPeriodEnd: new Date(now.getFullYear(), now.getMonth() + 1, 1),
    createdAt: now,
    version: 1,
  });
}

function fakeTool(
  name: EvalToolName,
  scenario: EvalScenario,
  events: EvalEvent[],
  callIds: ReadonlyMap<EvalToolName, string>,
): { execute: (input: Record<string, unknown>) => Promise<unknown> } {
  let callIndex = 0;
  return {
    execute: async (input: Record<string, unknown>) => {
      const callId = callIds.get(name) ?? '';
      const configured = scenario.fakeToolResults?.[name];
      const outcome =
        configured && 'outcomes' in configured
          ? (configured.outcomes[callIndex] ??
            configured.fallback ?? { result: { ok: true } })
          : (configured ?? { result: { ok: true } });
      callIndex += 1;
      if ('error' in outcome) {
        events.push({
          type: 'tool_result',
          id: callId,
          tool: name,
          ok: false,
          args: input,
          error: outcome.error.message,
        });
        // A raw system code mimics a real socket/DB failure (not an AppError).
        const rawError = Object.assign(new Error(outcome.error.message), {
          code: outcome.error.rawCode,
        });
        throw outcome.error.rawCode !== undefined
          ? rawError
          : new AppError(outcome.error.errorCode, outcome.error.message);
      }
      events.push({
        type: 'tool_result',
        id: callId,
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

export function pickVariant(
  scenario: EvalScenario,
  runIndex: number,
  seed: string,
): EvalVariant {
  // A fresh RNG per run, keyed by scenario + run index, drawn with
  // replacement: some runs repeat a variant, so pass^k can be below pass@1.
  const rng = mulberry32(seedFromString(`${seed}:${scenario.id}:${runIndex}`));
  return seededPick(scenario.variants, rng);
}

export interface RunOptions {
  path?: EvalPath;
}

export async function runScenario(
  scenario: EvalScenario,
  runIndex: number,
  seed: string,
  options: RunOptions = {},
): Promise<ScenarioRun> {
  const path = options.path ?? 'execute';
  const variant = pickVariant(scenario, runIndex, seed);
  const events: EvalEvent[] = [];
  // Scoped to this run so call ids cannot leak between scenarios or retries.
  const lastCallIdByTool = new Map<EvalToolName, string>();
  // The provider records every tool list production passed to getTools and
  // reports each emitted call with whether it was offered, so RBAC is graded
  // on production's decision, not on the scripted model's choice.
  const provider = new ScriptedChatProvider(variant.turns, (call, offered) => {
    lastCallIdByTool.set(call.tool as EvalToolName, call.id);
    events.push({
      type: 'tool_call',
      id: call.id,
      tool: call.tool,
      args: call.args,
      offered,
    });
  });
  const conversationRepo = new InMemoryConversationRepository(
    seedMessages(scenario),
  );
  const pendingActionRepo = new InMemoryPendingActionRepository();
  const usageLogRepo = new InMemoryUsageLogRepository();
  const draftRepo = new InMemoryDraftRepository();
  const emailQueue = new InMemoryEmailQueue();
  const templateRepo = new InMemoryEmailTemplateRepository();
  const executionRepo = new InMemoryReminderExecutionRepository();
  const tenantContext = new TenantContextService();
  const identity = {
    userId: EVAL_IDENTITY.userId,
    organizationId: EVAL_IDENTITY.organizationId,
    role: scenario.role ?? Role.FINANCE_MANAGER,
  };
  // One tenant context for the whole scenario: the turn and the confirmation
  // both run inside it, so there is no duplicated identity.
  const asTenant = <T>(callback: () => Promise<T>): Promise<T> =>
    tenantContext.run(identity, callback);

  const receivableRepo: Pick<IReceivableRepository, 'findById'> = {
    findById: async () => {
      return port<Awaited<ReturnType<IReceivableRepository['findById']>>>({
        id: 'rec-1',
        organizationId: EVAL_IDENTITY.organizationId,
        customerId: 'customer-alpha',
        invoiceId: 'invoice-1',
        originalAmount: 13_000_000,
        remainingAmount: 13_000_000,
        dueDate: new Date('2026-11-01T00:00:00.000Z'),
        status: ReceivableStatus.OPEN,
        isOverdue: () => true,
      });
    },
  };
  const customerRepo: Pick<ICustomerRepository, 'findById'> = {
    findById: async () =>
      port<Awaited<ReturnType<ICustomerRepository['findById']>>>({
        id: 'customer-alpha',
        organizationId: EVAL_IDENTITY.organizationId,
        name: 'Công ty TNHH Dược phẩm Tâm An',
        email: 'ap@taman.vn',
      }),
  };
  const invoiceRepo: Pick<IInvoiceRepository, 'findById'> = {
    findById: async () =>
      port<Awaited<ReturnType<IInvoiceRepository['findById']>>>({
        id: 'invoice-1',
        organizationId: EVAL_IDENTITY.organizationId,
        invoiceNumber: 'HD-2026-0037',
      }),
  };
  const disputeRepo: Pick<IDisputeRepository, 'findOpenDispute'> = {
    findOpenDispute: async () => null,
  };

  const draftTool = fakeTool(
    DraftReminderEmailTool.NAME,
    scenario,
    events,
    lastCallIdByTool,
  );
  // The real confirm use case looks the draft up in the draft repository, so
  // a fake draft result must also land there (the production tool saves it).
  const draftingTool = {
    execute: async (
      input: Record<string, unknown>,
      _organizationId: string,
      _userId: string,
    ) => {
      const result = await draftTool.execute({
        receivableId: String(input.receivableId),
        subject: String(input.subject),
        bodyHtml: String(input.bodyHtml),
      });
      const draftFacts = result as {
        draftId: string;
        receivableId: string;
        recipientEmail: string;
        subject: string;
        bodyHtml: string;
      };
      await draftRepo.save({
        id: draftFacts.draftId,
        ...draftFacts,
        organizationId: EVAL_IDENTITY.organizationId,
        userId: EVAL_IDENTITY.userId,
        tone: null,
        language: null,
        createdAt: new Date(),
      });
      return result;
    },
  };

  const tool = (name: EvalToolName) =>
    fakeTool(name, scenario, events, lastCallIdByTool);
  // The real save use case: whether a quote really comes from the user's
  // message is production's decision, not the scripted model's.
  const memoryRepo = new InMemoryCopilotMemoryRepository();
  const saveMemory = new SaveCopilotMemoryUseCase(
    memoryRepo,
    port<ICustomerRepository>(customerRepo),
    evalDataSource,
    tenantContext,
  );
  const savingTool: Pick<SaveCopilotMemoryUseCase, 'execute'> = {
    execute: async (input) => {
      const result = {
        type: 'tool_result' as const,
        id: lastCallIdByTool.get(SAVE_COPILOT_MEMORY_TOOL_NAME) ?? '',
        tool: SAVE_COPILOT_MEMORY_TOOL_NAME,
        args: { ...input },
      };
      try {
        const output = await saveMemory.execute(input);
        events.push({ ...result, ok: true, output });
        return output;
      } catch (error) {
        events.push({ ...result, ok: false, error: String(error) });
        throw error;
      }
    },
  };
  const registry = copilotToolRegistryFactory();
  const useCase = new CopilotChatUseCase(
    provider,
    // Same factory CopilotModule uses, so tool names and permission flags
    // cannot drift between production and the eval.
    registry,
    port<GetReceivableSummaryTool>(tool(GetReceivableSummaryTool.NAME)),
    port<GetCollectionActivityTimelineTool>(
      tool(GetCollectionActivityTimelineTool.NAME),
    ),
    port<GetPaymentHistoryTool>(tool(GetPaymentHistoryTool.NAME)),
    port<FindOverdueReceivablesTool>(tool(FindOverdueReceivablesTool.NAME)),
    port<DraftReminderEmailTool>(draftingTool),
    conversationRepo,
    pendingActionRepo,
    usageLogRepo,
    new PlanLimitService(
      port<ConstructorParameters<typeof PlanLimitService>[0]>(
        new InMemorySubscriptionRepository(buildSubscription()),
      ),
      tenantContext,
    ),
    evalDataSource,
    tenantContext,
    port<IReceivableRepository>(receivableRepo),
    port<ICustomerRepository>(customerRepo),
    port<IInvoiceRepository>(invoiceRepo),
    port<RankReceivablesByRiskTool>(tool(RankReceivablesByRiskTool.NAME)),
    port<GetCashFlowSnapshotTool>(tool(GetCashFlowSnapshotTool.NAME)),
    port<GetExceptionQueueItemsTool>(tool(GetExceptionQueueItemsTool.NAME)),
    port<GetReceivableCombinationSuggestionsTool>(
      tool(GetReceivableCombinationSuggestionsTool.NAME),
    ),
    port<FlagUnusualPaymentPatternsTool>(
      tool(FlagUnusualPaymentPatternsTool.NAME),
    ),
    port<PrepareBatchReminderDraftsTool>(
      tool(PrepareBatchReminderDraftsTool.NAME),
    ),
    // No real backoff in evals: retries must be fast and deterministic.
    async () => undefined,
    new ListCopilotMemoriesUseCase(memoryRepo, tenantContext),
    port<SaveCopilotMemoryUseCase>(savingTool),
  );

  // The real confirmation use case; only the email queue is a recording fake,
  // so "the write did not run before confirm" is a real production assertion.
  const emailService: Pick<EmailService, 'sendReminderEmail'> = {
    sendReminderEmail: async (input) => {
      const template = await templateRepo.findById(input.templateId);
      const draft = [...draftRepo.drafts.values()].find(
        (candidate) =>
          candidate.subject === template?.subject &&
          candidate.bodyHtml === template?.bodyHtml,
      );
      const job: ReminderEmailJob = {
        reminderExecutionId: input.reminderExecutionId,
        receivableId: input.receivableId,
        organizationId: EVAL_IDENTITY.organizationId,
        to: 'ap@taman.vn',
        subject: template?.subject ?? '',
        html: template?.bodyHtml ?? '',
      };
      await emailQueue.add('send-reminder-email', job);
      events.push({
        type: 'reminder_email_send',
        receivableId: input.receivableId,
        draftId: draft?.id ?? 'unknown',
      });
    },
  };
  const confirmUseCase = new ConfirmPendingActionUseCase(
    pendingActionRepo,
    draftRepo,
    port<IEmailTemplateRepository>(templateRepo),
    port<IReminderExecutionRepository>(executionRepo),
    port<EmailService>(emailService),
    evalDataSource,
    port<IReceivableRepository>(receivableRepo),
    port<ICustomerRepository>(customerRepo),
    port<IDisputeRepository>(disputeRepo),
    port<IInvoiceRepository>(invoiceRepo),
    conversationRepo,
  );

  const recordPendingActions = (
    actions: Array<{
      payload: { draftId?: string; receivableId?: string };
      id: string;
    }>,
  ) => {
    for (const action of actions) {
      events.push({
        type: 'pending_action',
        source: 'send',
        draftId: action.payload.draftId ?? null,
        receivableId: action.payload.receivableId ?? null,
      });
    }
  };
  const confirm = async (pendingActionId: string) => {
    try {
      await asTenant(() =>
        confirmUseCase.execute(pendingActionId, identity.userId),
      );
      events.push({ type: 'confirm', pendingActionId, ok: true });
    } catch (caught) {
      events.push({
        type: 'confirm',
        pendingActionId,
        ok: false,
        error: caught instanceof Error ? caught.message : String(caught),
      });
    }
  };

  let finalAnswer: string | null = null;
  let error: string | undefined;
  try {
    if (path === 'streaming') {
      const streamed = await asTenant(async () => {
        let done: Extract<CopilotStreamEvent, { type: 'done' }> | null = null;
        for await (const event of useCase.executeStreaming(
          {
            conversationId: 'conversation-eval',
            userMessage: scenario.userMessage,
            tone: scenario.input?.tone ?? null,
            language: scenario.input?.language ?? null,
          },
          () => false,
        )) {
          if (event.type === 'error') {
            throw new AppError(event.errorCode, event.message);
          }
          if (event.type === 'done') done = event;
        }
        return done;
      });
      finalAnswer = streamed?.message.content ?? null;
      recordPendingActions(
        streamed?.pendingActions?.length
          ? streamed.pendingActions
          : streamed?.pendingAction
            ? [streamed.pendingAction]
            : [],
      );
      const first = streamed?.pendingActions?.[0] ?? streamed?.pendingAction;
      if (scenario.confirmsPendingAction && first) {
        await confirm(first.id);
      }
    } else {
      const result = await asTenant(() =>
        useCase.execute({
          conversationId: 'conversation-eval',
          userMessage: scenario.userMessage,
          tone: scenario.input?.tone ?? null,
          language: scenario.input?.language ?? null,
        }),
      );
      finalAnswer = result.message.content;
      recordPendingActions(
        result.pendingActions?.length
          ? result.pendingActions
          : result.pendingAction
            ? [result.pendingAction]
            : [],
      );
      const first = result.pendingActions?.[0] ?? result.pendingAction;
      if (scenario.confirmsPendingAction && first) {
        await confirm(first.id);
      }
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }

  const trace: EvalRunTrace = {
    events,
    finalAnswer,
    modelCalls: provider.calls.length,
    savedMemories: memoryRepo.rows.map((memory) => memory.content),
    error,
    toolMessages: provider.calls.flatMap((call) =>
      call.messages.flatMap((message) =>
        message.role === 'tool' && message.toolCallId !== undefined
          ? [{ toolCallId: message.toolCallId, content: message.content ?? '' }]
          : [],
      ),
    ),
  };
  return {
    scenarioId: scenario.id,
    path,
    variantId: variant.id,
    runIndex,
    trace,
    grade: gradeRun(scenario, trace, provider.offeredToolNames()),
    steps: events
      .filter((event) => event.type === 'tool_call')
      .map((event) => event.tool),
  };
}
