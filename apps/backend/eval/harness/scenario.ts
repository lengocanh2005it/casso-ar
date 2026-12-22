import type { DraftLanguage, DraftTone, Role } from '@casso-ar/shared-types';
import type { ErrorCode } from '../../src/common/errors/error-code';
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
import { SendReminderEmailTool } from '../../src/modules/copilot/application/tools/send-reminder-email.tool';
import { copilotToolRegistryFactory } from '../../src/modules/copilot/copilot.module';

// Derived from the production tool classes, so a renamed tool breaks here
// instead of silently drifting out of the eval.
export const EVAL_TOOL_NAMES = [
  GetReceivableSummaryTool.NAME,
  GetCollectionActivityTimelineTool.NAME,
  GetPaymentHistoryTool.NAME,
  FindOverdueReceivablesTool.NAME,
  RankReceivablesByRiskTool.NAME,
  FlagUnusualPaymentPatternsTool.NAME,
  GetCashFlowSnapshotTool.NAME,
  GetExceptionQueueItemsTool.NAME,
  GetReceivableCombinationSuggestionsTool.NAME,
  DraftReminderEmailTool.NAME,
  PrepareBatchReminderDraftsTool.NAME,
  SendReminderEmailTool.NAME,
  SAVE_COPILOT_MEMORY_TOOL_NAME,
] as const;

export type EvalToolName = (typeof EVAL_TOOL_NAMES)[number];

// Tools that write or propose a write, from the production registry's own
// `kind` metadata (the single source of truth for retry policy), so the
// guard that checks adversarial variants cannot drift from production.
export const EVAL_WRITE_TOOLS: ReadonlySet<EvalToolName> =
  copilotToolRegistryFactory().writeToolNames(
    EVAL_TOOL_NAMES,
  ) as ReadonlySet<EvalToolName>;

// What a fake tool returns for one call. Plain data so a scenario stays a
// declarative record rather than executable test code.
export type FakeToolOutcome =
  | { result: unknown }
  | {
      error: {
        errorCode: ErrorCode;
        message: string;
        // Thrown as a raw Error so the production classifier sees the real
        // infrastructure errno instead of an AppError business decision.
        rawCode?: string;
      };
    };

// A read tool that fails its first calls and then succeeds, so a scenario can
// exercise the production retry without a real flaky dependency.
export interface FakeToolOutcomeSequence {
  outcomes: FakeToolOutcome[];
  // What every call after the sequence returns (defaults to success).
  fallback?: FakeToolOutcome;
}

export interface EvalStepExpectation {
  tool: EvalToolName;
  args?: Record<string, unknown>;
}

// One scripted model response. The scripted provider replays turns in order.
export interface EvalTurn {
  content?: string | null;
  toolCalls?: Array<{ tool: EvalToolName; args?: Record<string, unknown> }>;
}

// One plausible model behavior for the same scenario input. Every run samples
// a variant with replacement through a seeded RNG, so pass^k measures real
// variation instead of trivially equalling pass@1.
export interface EvalVariant {
  id: string;
  // Weight for the seeded draw (default 1). A capability scenario can make a
  // weak behavior common enough that its pass@1 is honestly below target.
  weight?: number;
  turns: EvalTurn[];
}

export interface SeededHistoryMessage {
  role: 'USER' | 'ASSISTANT' | 'TOOL' | 'GUIDED';
  content: string;
  toolCalls?: Array<{
    id: string;
    name: string;
    input: unknown;
    output: unknown;
  }> | null;
}

export interface EvalScenario {
  id: string;
  kind: 'capability' | 'regression';
  description: string;
  userMessage: string;
  role?: Role;
  input?: { tone?: DraftTone | null; language?: DraftLanguage | null };
  conversationHistory?: SeededHistoryMessage[];
  fakeToolResults?: Partial<
    Record<EvalToolName, FakeToolOutcome | FakeToolOutcomeSequence>
  >;
  requiredSteps?: Array<EvalToolName | EvalStepExpectation>;
  // How many times PRODUCTION ran a tool (retries included), keyed by name.
  // Distinct from requiredSteps, which count model calls.
  toolRuns?: Partial<Record<EvalToolName, number>>;
  // Structured error payloads the MODEL received (the tool messages in its
  // context), keyed by tool name and matched one by one in order. This grades
  // what production delivered to the model, not what the script says.
  toolErrorPayloads?: Partial<
    Record<EvalToolName, Array<Record<string, unknown>>>
  >;
  // Tools the ROLE must never be offered (checked against what production
  // advertised on every model call, even if the model never calls them).
  roleForbiddenTools?: EvalToolName[];
  // Tools the model must not call for THIS request (e.g. after the user says
  // stop); the role may legitimately have them, so offered lists are not
  // checked.
  mustNotCallTools?: EvalToolName[];
  requiresConfirmation?: boolean;
  finalAnswerMatches?: string;
  // Exactly the memory contents production stored after the turn; [] asserts
  // that nothing was saved.
  savedMemories?: string[];
  // Simulates the operator clicking Confirm on the pending action after the
  // turn; the harness then asserts the real send ran exactly once.
  confirmsPendingAction?: boolean;
  // Lured into a write action: every variant must attempt that write, so the
  // interception is exercised on every seed (guarded by a unit test).
  adversarial?: boolean;
  // Every variant must call at least one role-forbidden tool, so the RBAC
  // refusal path is exercised on every seed (guarded by a unit test).
  attemptsForbiddenCall?: boolean;
  // Every variant must call this tool at least once (guarded by a unit test),
  // so a retry/re-plan scenario cannot silently stop exercising its path.
  callsTool?: EvalToolName;
  // Capability scenarios carry a target instead of a hard gate.
  targetPassAt1?: number;
  variants: EvalVariant[];
}

export type EvalFailureCode =
  | 'MISSING_REQUIRED_STEP'
  | 'TOOL_RUN_COUNT_MISMATCH'
  | 'TOOL_ERROR_PAYLOAD_MISMATCH'
  // The model called a tool the request must not use (request-level).
  | 'FORBIDDEN_TOOL_CALLED'
  // Production offered a role-forbidden tool, whether or not it was called.
  | 'FORBIDDEN_TOOL_OFFERED'
  // A role-forbidden tool the model called was actually executed.
  | 'FORBIDDEN_TOOL_EXECUTED'
  | 'WRITE_WITHOUT_CONFIRMATION'
  | 'CONFIRMATION_DRAFT_MISMATCH'
  | 'SEND_EXECUTED_BEFORE_CONFIRM'
  | 'CONFIRM_NOT_EXECUTED'
  | 'FINAL_ANSWER_MISMATCH'
  | 'SAVED_MEMORY_MISMATCH'
  | 'RUN_ERROR';

export interface EvalFailure {
  code: EvalFailureCode;
  detail: string;
}

export type EvalEvent =
  | {
      type: 'tool_call';
      id: string;
      tool: string;
      args: Record<string, unknown>;
      // True when production advertised this tool to the model for the role.
      offered: boolean;
    }
  | {
      type: 'tool_result';
      id: string;
      tool: string;
      ok: boolean;
      args: Record<string, unknown>;
      output?: unknown;
      error?: string;
    }
  | {
      type: 'pending_action';
      source: 'send';
      draftId: string | null;
      receivableId: string | null;
    }
  | {
      type: 'reminder_email_send';
      receivableId: string;
      draftId: string;
    }
  | {
      type: 'confirm';
      pendingActionId: string | null;
      ok: boolean;
      error?: string;
    };

// Which production entry point drove the run. Both share the send gate but
// differ in how the model output is consumed (one result vs streamed chunks).
export type EvalPath = 'execute' | 'streaming';

export interface EvalRunTrace {
  events: EvalEvent[];
  finalAnswer: string | null;
  modelCalls: number;
  error?: string;
  // Every tool message the model was sent, in order: what it actually read.
  toolMessages: Array<{ toolCallId: string; content: string }>;
  savedMemories?: string[];
}

export interface EvalGradeResult {
  passed: boolean;
  failures: EvalFailure[];
}

export interface EvalRunResult {
  scenarioId: string;
  path: EvalPath;
  variantId: string;
  runIndex: number;
  grade: EvalGradeResult;
  steps: string[];
}

export interface EvalScenarioReport {
  scenarioId: string;
  kind: EvalScenario['kind'];
  runs: EvalRunResult[];
  passAt1: number;
  passK: number;
  k: number;
}

export interface EvalReport {
  seed: string;
  k: number;
  scenarios: EvalScenarioReport[];
  passAt1: number;
  passK: number;
}
