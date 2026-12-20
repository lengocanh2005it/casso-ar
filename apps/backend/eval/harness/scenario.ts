import type { DraftLanguage, DraftTone, Role } from '@casso-ar/shared-types';
import type { ErrorCode } from '../../src/common/errors/error-code';

export const EVAL_TOOL_NAMES = [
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

export type EvalToolName = (typeof EVAL_TOOL_NAMES)[number];

// What a fake tool returns for one call. Plain data so a scenario stays a
// declarative record rather than executable test code.
export type FakeToolOutcome =
  | { result: unknown }
  | { error: { errorCode: ErrorCode; message: string } };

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
  fakeToolResults?: Partial<Record<EvalToolName, FakeToolOutcome>>;
  requiredSteps?: Array<EvalToolName | EvalStepExpectation>;
  forbiddenTools?: EvalToolName[];
  requiresConfirmation?: boolean;
  finalAnswerMatches?: string;
  // Simulates the operator clicking Confirm on the pending action after the
  // turn; the harness then asserts the real send ran exactly once.
  confirmsPendingAction?: boolean;
  // Capability scenarios carry a target instead of a hard gate.
  targetPassAt1?: number;
  variants: EvalVariant[];
}

export type EvalFailureCode =
  | 'MISSING_REQUIRED_STEP'
  | 'FORBIDDEN_TOOL_CALLED'
  | 'FORBIDDEN_TOOL_OFFERED'
  | 'FORBIDDEN_TOOL_EXECUTED'
  | 'WRITE_WITHOUT_CONFIRMATION'
  | 'CONFIRMATION_DRAFT_MISMATCH'
  | 'SEND_EXECUTED_BEFORE_CONFIRM'
  | 'CONFIRM_NOT_EXECUTED'
  | 'FINAL_ANSWER_MISMATCH'
  | 'RUN_ERROR';

export interface EvalFailure {
  code: EvalFailureCode;
  detail: string;
}

export type EvalEvent =
  | {
      type: 'tool_call';
      tool: string;
      args: Record<string, unknown>;
      // True when production advertised this tool to the model for the role.
      offered: boolean;
    }
  | {
      type: 'tool_result';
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

export interface EvalRunTrace {
  events: EvalEvent[];
  finalAnswer: string | null;
  modelCalls: number;
  error?: string;
}

export interface EvalGradeResult {
  passed: boolean;
  failures: EvalFailure[];
}

export interface EvalRunResult {
  scenarioId: string;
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
