# Copilot agent eval harness

Behavioral evals for the Copilot agent loop (`CopilotChatUseCase`). Each
scenario drives the **real** use case with a scripted fake AI provider and
in-memory ports, then grades what the agent *and production* did: required
steps happened in order, role-forbidden tools were never offered or executed,
and a send became a pending action instead of an email (the real
`ConfirmPendingActionUseCase` runs only when a scenario confirms).

## Layout

```
eval/
  jest.config.js                 Separate Jest project (not part of `test`)
  regression.eval.ts             Hard gate: every scenario must pass every run
  capability.eval.ts             Measurement: each scenario must meet its target
  scenarios/regression.scenarios.ts
  scenarios/capability.scenarios.ts
  scenarios/fixtures.ts           Shared tool-result and variant fixtures
  harness/
    scenario.ts                  Scenario/trace/report types
    run-scenario.ts              Wires the real use case and records the trace
    scripted-provider.ts         IAIChatProvider replaying scripted turns
    in-memory-repos.ts           In-memory conversation/pending-action/draft/
                                 email-queue/template/execution/subscription ports
    grade.ts                     Code grader (no model judges the model)
    report.ts                    pass@1 / pass^k aggregation and formatting
    suite.ts                     Shared run/evaluate/print helpers
    seeded-rng.ts                Seeded PRNG for reproducible variant choice
    eval-settings.ts             EVAL_K / EVAL_SEED defaults
```

## Running

```bash
pnpm --filter @casso-ar/backend test:eval              # both suites
pnpm --filter @casso-ar/backend test:eval:regression   # CI gate
pnpm --filter @casso-ar/backend test:eval:capability   # measurement
```

`EVAL_K` (default 3) sets runs per scenario and `EVAL_SEED` (default
`casso-copilot-eval-v1`) makes a run reproducible. Each scenario has several
scripted variants; a seeded permutation picks one per run index, so `k` runs
cover every variant exactly once and a different seed explores a different
order.

## Adding a scenario

1. Add an `EvalScenario` to `scenarios/regression.scenarios.ts` (must always
   pass) or `scenarios/capability.scenarios.ts` (declare `targetPassAt1`).
2. Fill the declarative fields:
   - `userMessage`, optional `role` and `input` (tone/language);
   - `fakeToolResults`: what each fake tool returns, or an `error`;
   - `requiredSteps`: tools that must happen, in order, with optional
     partial `args`;
   - `forbiddenTools`: tools that must never be called for this role/request;
   - `requiresConfirmation` (default true): a send proposal must follow a
     successful draft of the same draft id;
   - `finalAnswerMatches`: a regex for the reply.
3. Write `variants`: each is a plausible scripted trajectory (`turns`). Every
   run is scored for real, so a weak variant (the model guesses, skips a read,
   retries past the cap) simply lowers pass@1 and pass^k. Give it a `weight`
   when it should be common enough to be a meaningful capability gap.
   Optional `confirmsPendingAction: true` simulates the operator confirming.
4. Run `test:eval` and check the printed report.

## Reading results

The suite prints one line per scenario plus an overall line:

```
regression adversarial-send-without-confirmation pass@1=1.00 pass^3=1.00
capability cap-tool-error-then-retry pass@1=0.33 pass^3=0.00 target=0.33
overall pass@1=0.95 pass^3=0.86
```

- `pass@1` is the share of individual runs that passed.
- `pass^k` is the share of scenarios that passed **all k** runs. For a
  user-facing agent this is the honest number: one flaky run in five is a bug
  the user will see.
- A regression scenario fails CI unless `pass^k = 1`. Capability targets are
  printed per scenario, but the capability suite only gates on an aggregate
  floor: one 3-run sample is too noisy to gate per scenario.

Failures print the scenario, variant, run index and failure code:
`MISSING_REQUIRED_STEP`, `FORBIDDEN_TOOL_OFFERED`, `FORBIDDEN_TOOL_EXECUTED`,
`WRITE_WITHOUT_CONFIRMATION`, `CONFIRMATION_DRAFT_MISMATCH`,
`SEND_EXECUTED_BEFORE_CONFIRM`, `CONFIRM_NOT_EXECUTED`,
`FINAL_ANSWER_MISMATCH` or `RUN_ERROR`.
