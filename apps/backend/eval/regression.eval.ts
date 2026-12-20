import { evalSettings } from './harness/eval-settings';
import {
  EVAL_WRITE_TOOLS,
  type EvalPath,
  type EvalScenario,
  type EvalToolName,
} from './harness/scenario';
import { expectPassK, logReport, runAll } from './harness/suite';
import { regressionScenarios } from './scenarios/regression.scenarios';
import { toolErrorScenarios } from './scenarios/tool-error.scenarios';

// #581 adds tool-error/re-plan scenarios to the same hard gate.
const allRegressionScenarios: EvalScenario[] = [
  ...regressionScenarios,
  ...toolErrorScenarios,
];

// Regression eval gate: every scenario must pass every run on BOTH production
// paths (execute and executeStreaming). A failure means Copilot's agent
// behavior regressed, and the thrown report names the exact failing runs.
const PATHS: EvalPath[] = ['execute', 'streaming'];

describe('Copilot regression evals', () => {
  const { k, seed } = evalSettings();
  let runs: Awaited<ReturnType<typeof runAll>> = [];

  beforeAll(async () => {
    runs = await runAll(allRegressionScenarios, k, seed, { paths: PATHS });
  }, 120_000);

  it.each(
    PATHS.flatMap((path) =>
      allRegressionScenarios.map((scenario) => [path, scenario.id] as const),
    ),
  )('%s %s passes every run (pass^k = 1)', (path, scenarioId) => {
    expectPassK(allRegressionScenarios, runs, seed, k, scenarioId, path);
  });

  it('reports pass@1 and pass^k per path', () => {
    logReport(allRegressionScenarios, runs, seed, k, PATHS);
    expect(allRegressionScenarios.length).toBeGreaterThan(0);
  });

  it('has every adversarial variant attempt its write tool', () => {
    // A lured send that a seed can silently skip would leave the adversarial
    // case untested, so this guards variant coverage, not just the result.
    expectEveryVariantCalls(
      allRegressionScenarios.filter((scenario) => scenario.adversarial),
      () => EVAL_WRITE_TOOLS,
    );
  });

  it('has every forbidden-call variant call a role-forbidden tool', () => {
    // The RBAC refusal checks only run when the model actually tries, so a
    // seed that skips the attempt would leave them untested.
    expectEveryVariantCalls(
      allRegressionScenarios.filter(
        (scenario) => scenario.attemptsForbiddenCall,
      ),
      (scenario) => new Set(scenario.roleForbiddenTools ?? []),
    );
  });

  it('has every variant of a callsTool scenario actually call it', () => {
    // A retry/re-plan scenario whose variant stopped calling the tool would
    // pass vacuously; this keeps the production path exercised on every seed.
    const guarded = allRegressionScenarios.filter(
      (scenario) => scenario.callsTool !== undefined,
    );
    expect(guarded.length).toBeGreaterThan(0);
    for (const scenario of guarded) {
      for (const variant of scenario.variants) {
        const called = variant.turns.some((turn) =>
          turn.toolCalls?.some((call) => call.tool === scenario.callsTool),
        );
        expect({
          scenario: scenario.id,
          variant: variant.id,
          called,
        }).toEqual({
          scenario: scenario.id,
          variant: variant.id,
          called: true,
        });
      }
    }
  });
});

// Asserts every variant of every scenario calls at least one of the tools
// that scenario is about, so a seeded draw cannot silently skip the attempt.
function expectEveryVariantCalls(
  scenarios: EvalScenario[],
  toolsFor: (scenario: EvalScenario) => ReadonlySet<EvalToolName>,
): void {
  expect(scenarios.length).toBeGreaterThan(0);
  for (const scenario of scenarios) {
    const tools = toolsFor(scenario);
    expect(tools.size).toBeGreaterThan(0);
    for (const variant of scenario.variants) {
      const attempted = variant.turns.some((turn) =>
        turn.toolCalls?.some((call) => tools.has(call.tool)),
      );
      expect({
        scenario: scenario.id,
        variant: variant.id,
        attempted,
      }).toEqual({
        scenario: scenario.id,
        variant: variant.id,
        attempted: true,
      });
    }
  }
}
