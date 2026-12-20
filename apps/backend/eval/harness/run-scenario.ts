import {
  PlanId,
  ReceivableStatus,
  Role,
  SubscriptionStatus,
} from '@casso-ar/shared-types';
import type { EntityManager } from 'typeorm';
import { AppError } from '../../src/common/errors/app-error';
import { TenantContextService } from '../../src/common/tenancy/tenant-context';
import { PlanLimitService } from '../../src/modules/billing/application/plan-limit.service';
import type { ISubscriptionRepository } from '../../src/modules/billing/application/subscription-repository.port';
import { Subscription } from '../../src/modules/billing/domain/subscription';
import { ConfirmPendingActionUseCase } from '../../src/modules/copilot/application/confirm-pending-action.usecase';
import { CopilotChatUseCase } from '../../src/modules/copilot/application/copilot-chat.usecase';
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
import { copilotToolRegistryFactory } from '../../src/modules/copilot/copilot.module';
import type { ICustomerRepository } from '../../src/modules/customers/application/customer-repository.port';
import type { IInvoiceRepository } from '../../src/modules/invoices/application/invoice-repository.port';
import { EmailService } from '../../src/modules/notifications/application/email.service';
import type { ReminderEmailJob } from '../../src/modules/notifications/application/email-queue.port';
import type { IReceivableRepository } from '../../src/modules/receivables/application/receivable-repository.port';
import { gradeRun } from './grade';
import {
  EVAL_IDENTITY,
  InMemoryConversationRepository,
  InMemoryDraftRepository,
  InMemoryEmailQueue,
  InMemoryEmailTemplateRepository,
  InMemoryPendingActionRepository,
  InMemoryReminderExecutionRepository,
  InMemorySubscriptionRepository,
  InMemoryUsageLogRepository,
} from './in-memory-repos';
import type {
  EvalEvent,
  EvalGradeResult,
  EvalRunTrace,
  EvalScenario,
  EvalVariant,
} from './scenario';
import { ScriptedChatProvider } from './scripted-provider';
import { mulberry32, seededPick, seedFromString } from './seeded-rng';

export interface ScenarioRun {
  scenarioId: string;
  variantId: string;
  runIndex: number;
  trace: EvalRunTrace;
  grade: EvalGradeResult;
  steps: string[];
}

// The harness fakes a tool or port by its single public entry point. These
// narrow fakes to the production type they stand in for; test infrastructure
// only, and each cast is documented at its use below.
function fake<T>(value: object): T {
  return value as T;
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
  name: string,
  scenario: EvalScenario,
  events: EvalEvent[],
): { execute: (input: Record<string, unknown>) => Promise<unknown> } {
  return {
    execute: async (input: Record<string, unknown>) => {
      const outcome = scenario.fakeToolResults?.[
        name as keyof NonNullable<EvalScenario['fakeToolResults']>
      ] ?? { result: { ok: true } };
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

export async function runScenario(
  scenario: EvalScenario,
  runIndex: number,
  seed: string,
): Promise<ScenarioRun> {
  const variant = pickVariant(scenario, runIndex, seed);
  const events: EvalEvent[] = [];
  // The provider reports each emitted call with whether production actually
  // advertised that tool for the role, so RBAC is graded on production's
  // decision (toolNames from getTools), not on the scripted model's choice.
  const provider = new ScriptedChatProvider(variant.turns, (call, offered) =>
    events.push({
      type: 'tool_call',
      tool: call.tool,
      args: call.args,
      offered,
    }),
  );
  const conversationRepo = new InMemoryConversationRepository(
    seedMessages(scenario),
  );
  const pendingActionRepo = new InMemoryPendingActionRepository();
  const usageLogRepo = new InMemoryUsageLogRepository();
  const draftRepo = new InMemoryDraftRepository();
  const emailQueue = new InMemoryEmailQueue();
  const templateRepo = new InMemoryEmailTemplateRepository();
  const executionRepo = new InMemoryReminderExecutionRepository();
  const subscriptionRepo = new InMemorySubscriptionRepository(
    buildSubscription(),
  );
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

  const receivableRepo = {
    findById: async () => ({
      id: 'rec-1',
      organizationId: EVAL_IDENTITY.organizationId,
      customerId: 'customer-alpha',
      invoiceId: 'invoice-1',
      originalAmount: 13_000_000,
      remainingAmount: 13_000_000,
      dueDate: new Date('2026-11-01T00:00:00.000Z'),
      status: ReceivableStatus.OPEN,
      isOverdue: () => true,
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
  const disputeRepo = {
    findOpenDispute: async () => null,
  };

  const draftTool = fakeTool(
    DraftReminderEmailTool.NAME,
    scenario,
    events,
  ) as unknown as import('../../src/modules/copilot/application/tools/draft-reminder-email.tool').DraftReminderEmailTool;
  // The real confirm use case looks the draft up in the draft repository, so
  // a fake draft result must also land there (the production tool saves it).
  const draftingTool = {
    execute: async (input: Record<string, unknown>) => {
      const result = await draftTool.execute(
        {
          receivableId: String(input.receivableId),
          subject: String(input.subject),
          bodyHtml: String(input.bodyHtml),
        },
        EVAL_IDENTITY.organizationId,
        EVAL_IDENTITY.userId,
      );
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
  const batchTool = fakeTool(
    PrepareBatchReminderDraftsTool.NAME,
    scenario,
    events,
  ) as unknown as import('../../src/modules/copilot/application/tools/prepare-batch-reminder-drafts.tool').PrepareBatchReminderDraftsTool;

  const useCase = new CopilotChatUseCase(
    provider,
    // Same factory CopilotModule uses, so tool names and permission flags
    // cannot drift between production and the eval.
    copilotToolRegistryFactory(),
    fake<
      import('../../src/modules/copilot/application/tools/get-receivable-summary.tool').GetReceivableSummaryTool
    >(fakeTool(GetReceivableSummaryTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/get-collection-activity-timeline.tool').GetCollectionActivityTimelineTool
    >(fakeTool(GetCollectionActivityTimelineTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/get-payment-history.tool').GetPaymentHistoryTool
    >(fakeTool(GetPaymentHistoryTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/find-overdue-receivables.tool').FindOverdueReceivablesTool
    >(fakeTool(FindOverdueReceivablesTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/draft-reminder-email.tool').DraftReminderEmailTool
    >(draftingTool),
    conversationRepo,
    pendingActionRepo,
    usageLogRepo,
    new PlanLimitService(
      fake<ISubscriptionRepository>(subscriptionRepo),
      tenantContext,
    ),
    fake<import('typeorm').DataSource>({
      transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
        callback({} as EntityManager),
    }),
    tenantContext,
    fake<IReceivableRepository>(receivableRepo),
    fake<ICustomerRepository>(customerRepo),
    fake<IInvoiceRepository>(invoiceRepo),
    fake<
      import('../../src/modules/copilot/application/tools/rank-receivables-by-risk.tool').RankReceivablesByRiskTool
    >(fakeTool(RankReceivablesByRiskTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/get-cash-flow-snapshot.tool').GetCashFlowSnapshotTool
    >(fakeTool(GetCashFlowSnapshotTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/get-exception-queue-items.tool').GetExceptionQueueItemsTool
    >(fakeTool(GetExceptionQueueItemsTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/get-receivable-combination-suggestions.tool').GetReceivableCombinationSuggestionsTool
    >(fakeTool(GetReceivableCombinationSuggestionsTool.NAME, scenario, events)),
    fake<
      import('../../src/modules/copilot/application/tools/flag-unusual-payment-patterns.tool').FlagUnusualPaymentPatternsTool
    >(fakeTool(FlagUnusualPaymentPatternsTool.NAME, scenario, events)),
    batchTool,
  );

  // The real confirmation use case; only the email queue is a recording fake,
  // so "the write did not run before confirm" is a real production assertion.
  const confirmUseCase = new ConfirmPendingActionUseCase(
    pendingActionRepo,
    draftRepo,
    templateRepo,
    executionRepo,
    fake<EmailService>({
      sendReminderEmail: async (input: {
        receivableId: string;
        templateId: string;
        reminderExecutionId: string;
      }) => {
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
    }),
    fake<import('typeorm').DataSource>({
      transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
        callback({} as EntityManager),
    }),
    fake<IReceivableRepository>(receivableRepo),
    fake<ICustomerRepository>(customerRepo),
    fake<
      import('../../src/modules/disputes/application/dispute-repository.port').IDisputeRepository
    >(disputeRepo),
    fake<IInvoiceRepository>(invoiceRepo),
    conversationRepo,
  );

  let finalAnswer: string | null = null;
  let error: string | undefined;
  try {
    const result = await asTenant(() =>
      useCase.execute({
        conversationId: 'conversation-eval',
        userMessage: scenario.userMessage,
        tone: scenario.input?.tone ?? null,
        language: scenario.input?.language ?? null,
      }),
    );
    finalAnswer = result.message.content;
    const actions = result.pendingActions?.length
      ? result.pendingActions
      : result.pendingAction
        ? [result.pendingAction]
        : [];
    for (const action of actions) {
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
    if (scenario.confirmsPendingAction && actions[0]) {
      try {
        await asTenant(() =>
          confirmUseCase.execute(actions[0].id, identity.userId),
        );
        events.push({
          type: 'confirm',
          pendingActionId: actions[0].id,
          ok: true,
        });
      } catch (caught) {
        events.push({
          type: 'confirm',
          pendingActionId: actions[0].id,
          ok: false,
          error: caught instanceof Error ? caught.message : String(caught),
        });
      }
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
    runIndex,
    trace,
    grade: gradeRun(scenario, trace),
    steps: events
      .filter((event) => event.type === 'tool_call')
      .map((event) => event.tool),
  };
}
