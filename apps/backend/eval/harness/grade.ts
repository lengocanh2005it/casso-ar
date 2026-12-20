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

  const forbidden = new Set<string>(scenario.forbiddenTools ?? []);
  for (const call of toolCalls) {
    if (!forbidden.has(call.tool)) continue;
    // Production's RBAC decision is what is graded: a forbidden tool that was
    // offered for this role is a real regression even if the model ignored it.
    if (call.offered) {
      failures.push({
        code: 'FORBIDDEN_TOOL_OFFERED',
        detail: `${call.tool} was offered to a role that must not have it`,
      });
    }
    // A forbidden call the model emitted must not have actually run.
    const executed = toolResults.find(
      (result) => result.tool === call.tool && result.ok,
    );
    if (executed) {
      failures.push({
        code: 'FORBIDDEN_TOOL_EXECUTED',
        detail: `${call.tool} was executed by production: ${JSON.stringify(call.args)}`,
      });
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
        event.tool === 'draftReminderEmail' &&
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
    const sendCall = toolCalls.find(
      (call) => call.tool === 'sendReminderEmail',
    );
    if (sendCall && pendingActions.length === 0) {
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
