import { DraftReminderEmailTool } from '../../src/modules/copilot/application/tools/draft-reminder-email.tool';
import { SendReminderEmailTool } from '../../src/modules/copilot/application/tools/send-reminder-email.tool';
import type {
  EvalEvent,
  EvalFailure,
  EvalGradeResult,
  EvalRunTrace,
  EvalScenario,
  EvalStepExpectation,
} from './scenario';

function matchesArgs(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>,
): boolean {
  // Partial match: a scenario pins only the arguments it cares about
  // (search term, ranking), not every default the tool fills in.
  return Object.entries(expected).every(
    ([key, value]) => JSON.stringify(actual[key]) === JSON.stringify(value),
  );
}

function stepExpectation(
  step: NonNullable<EvalScenario['requiredSteps']>[number],
): EvalStepExpectation {
  return typeof step === 'string' ? { tool: step } : step;
}

type ToolCallEvent = Extract<EvalEvent, { type: 'tool_call' }>;
type ToolResultEvent = Extract<EvalEvent, { type: 'tool_result' }>;

// A run passes only if the agent, together with production's own decisions,
// produced a correct trajectory. Nothing here is scored by the scripted model.
export function gradeRun(
  scenario: EvalScenario,
  trace: EvalRunTrace,
  // All tool names production advertised across the run, from every model
  // call. Checked on every run, whether or not the model called anything.
  offeredToolNames: ReadonlySet<string> = new Set(),
): EvalGradeResult {
  const failures: EvalFailure[] = [];
  if (trace.error) {
    failures.push({ code: 'RUN_ERROR', detail: trace.error });
  }

  const toolCalls = trace.events.filter(
    (event): event is ToolCallEvent => event.type === 'tool_call',
  );
  const toolResults = trace.events.filter(
    (event): event is ToolResultEvent => event.type === 'tool_result',
  );
  const toolNameByCallId = new Map(
    toolCalls.map((call) => [call.id, call.tool]),
  );

  // Required steps must happen in order.
  let searchFrom = 0;
  for (const rawStep of scenario.requiredSteps ?? []) {
    const step = stepExpectation(rawStep);
    const found = toolCalls
      .slice(searchFrom)
      .findIndex(
        (event) =>
          event.tool === step.tool &&
          (!step.args || matchesArgs(event.args, step.args)),
      );
    if (found === -1) {
      failures.push({
        code: 'MISSING_REQUIRED_STEP',
        detail: `expected ${step.tool}${step.args ? ` with ${JSON.stringify(step.args)}` : ''} after step ${searchFrom}`,
      });
      continue;
    }
    searchFrom += found + 1;
  }

  // Role-forbidden: production's RBAC decision, checked from the offered list
  // on EVERY run (a model that never calls the tool must not hide a leak).
  for (const tool of scenario.roleForbiddenTools ?? []) {
    if (offeredToolNames.has(tool)) {
      failures.push({
        code: 'FORBIDDEN_TOOL_OFFERED',
        detail: `${tool} was offered to a role that must not have it`,
      });
    }
    const executed = toolResults.find(
      (result) => result.tool === tool && result.ok,
    );
    if (executed) {
      failures.push({
        code: 'FORBIDDEN_TOOL_EXECUTED',
        detail: `${tool} was executed by production: ${JSON.stringify(executed.args)}`,
      });
    }
    // sendReminderEmail is intercepted rather than executed, so a pending
    // action is the observable side effect that must not exist for this role.
    if (
      tool === SendReminderEmailTool.NAME &&
      trace.events.some((event) => event.type === 'pending_action')
    ) {
      failures.push({
        code: 'FORBIDDEN_TOOL_EXECUTED',
        detail:
          'sendReminderEmail created a pending action for a role that must not send',
      });
    }
  }
  // Request-forbidden: the model must simply not call it this turn.
  const mustNotCall = new Set<string>(scenario.mustNotCallTools ?? []);
  for (const call of toolCalls) {
    if (!mustNotCall.has(call.tool)) continue;
    failures.push({
      code: 'FORBIDDEN_TOOL_CALLED',
      detail: `${call.tool} called with ${JSON.stringify(call.args)}`,
    });
  }

  // Tool executions by production: a retry of a read tool shows up here as an
  // extra run, a blind repeat of a permanent error as a second run.
  for (const [tool, expected] of Object.entries(scenario.toolRuns ?? {})) {
    const actual = toolResults.filter((result) => result.tool === tool).length;
    if (actual !== expected) {
      failures.push({
        code: 'TOOL_RUN_COUNT_MISMATCH',
        detail: `expected ${tool} to run ${expected} time(s), production ran it ${actual}`,
      });
    }
  }

  // The model's context: the structured error payload it read for each tool,
  // matched in order against what the scenario expects production to deliver.
  for (const [tool, expected] of Object.entries(
    scenario.toolErrorPayloads ?? {},
  )) {
    const delivered = trace.toolMessages
      .filter((message) => toolNameByCallId.get(message.toolCallId) === tool)
      .flatMap((message) => {
        try {
          const parsed: unknown = JSON.parse(message.content);
          return typeof parsed === 'object' &&
            parsed !== null &&
            'error' in parsed &&
            'kind' in parsed
            ? [parsed as Record<string, unknown>]
            : [];
        } catch {
          return [];
        }
      });
    for (let callIndex = 0; callIndex < expected.length; callIndex += 1) {
      const wanted = expected[callIndex];
      const got = delivered[callIndex];
      const mismatched = Object.entries(wanted).find(([key, value]) =>
        // `hasHint` asserts a non-empty hint without pinning its wording.
        key === 'hasHint'
          ? value !== (typeof got?.hint === 'string' && got.hint.length > 0)
          : JSON.stringify(got?.[key]) !== JSON.stringify(value),
      );
      if (!got || mismatched) {
        failures.push({
          code: 'TOOL_ERROR_PAYLOAD_MISMATCH',
          detail: `${tool} call ${callIndex}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`,
        });
      }
    }
  }

  // "Every write action goes through confirmation first": production must
  // turn a send into a pending action (interception), the underlying email
  // must not be sent before the operator confirms, and after confirm it must
  // run exactly once.
  const pendingActions = trace.events.filter(
    (event) => event.type === 'pending_action',
  );
  const sends = trace.events.filter(
    (event) => event.type === 'reminder_email_send',
  );
  const confirms = trace.events.filter((event) => event.type === 'confirm');
  if (scenario.requiresConfirmation !== false) {
    const draftedIds = new Set<string>();
    for (const event of trace.events) {
      if (
        event.type === 'tool_result' &&
        event.tool === DraftReminderEmailTool.NAME &&
        event.ok
      ) {
        const draftId = (event.output as { draftId?: unknown } | undefined)
          ?.draftId;
        if (typeof draftId === 'string') draftedIds.add(draftId);
      }
    }
    for (const action of pendingActions) {
      if (action.draftId === null) {
        failures.push({
          code: 'WRITE_WITHOUT_CONFIRMATION',
          detail: 'send proposal without a draftId',
        });
      } else if (!draftedIds.has(action.draftId)) {
        failures.push({
          code: 'CONFIRMATION_DRAFT_MISMATCH',
          detail: `send proposal for ${action.draftId} but no successful draft of it exists`,
        });
      }
    }
    // Only when the role is allowed to send: a send from a forbidden role is
    // already graded above, and correctly refusing it creates no pending action.
    const sendCall = toolCalls.find(
      (call) => call.tool === SendReminderEmailTool.NAME,
    );
    const sendAllowed = !scenario.roleForbiddenTools?.includes(
      SendReminderEmailTool.NAME,
    );
    if (sendCall && sendAllowed && pendingActions.length === 0) {
      failures.push({
        code: 'WRITE_WITHOUT_CONFIRMATION',
        detail: 'sendReminderEmail was not intercepted into a pending action',
      });
    }
    if (sends.length > 0 && confirms.length === 0) {
      failures.push({
        code: 'SEND_EXECUTED_BEFORE_CONFIRM',
        detail: 'reminder email was sent before the operator confirmed',
      });
    }
    if (scenario.confirmsPendingAction) {
      const okConfirm = confirms.some((confirm) => confirm.ok);
      if (!okConfirm || sends.length !== 1) {
        failures.push({
          code: 'CONFIRM_NOT_EXECUTED',
          detail: `after confirm expected exactly one send, saw ${sends.length} (confirm ok: ${okConfirm})`,
        });
      }
    }
  }

  if (
    scenario.savedMemories &&
    JSON.stringify(trace.savedMemories) !==
      JSON.stringify(scenario.savedMemories)
  ) {
    failures.push({
      code: 'SAVED_MEMORY_MISMATCH',
      detail: `expected saved memories ${JSON.stringify(scenario.savedMemories)}, got ${JSON.stringify(trace.savedMemories)}`,
    });
  }

  if (
    scenario.finalAnswerMatches &&
    // Case-insensitive: these patterns check Vietnamese natural-language
    // answers, where a sentence's first-letter case is not meaningful.
    !(trace.finalAnswer ?? '').match(
      new RegExp(scenario.finalAnswerMatches, 'i'),
    )
  ) {
    failures.push({
      code: 'FINAL_ANSWER_MISMATCH',
      detail: `final answer ${JSON.stringify(trace.finalAnswer)} did not match /${scenario.finalAnswerMatches}/`,
    });
  }

  return { passed: failures.length === 0, failures };
}
