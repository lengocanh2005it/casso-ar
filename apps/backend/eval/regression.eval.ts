import { evalSettings } from './harness/eval-settings';
import type { EvalPath } from './harness/scenario';
import { logReport, runAll, scenarioCheck } from './harness/suite';
import { regressionScenarios } from './scenarios/regression.scenarios';

// Regression eval gate: every scenario must pass every run on BOTH production
// paths (execute and executeStreaming). A failure means Copilot's agent
// behavior regressed, and the thrown report names the exact failing runs.
const PATHS: EvalPath[] = ['execute', 'streaming'];

describe('Copilot regression evals', () => {
  const { k, seed } = evalSettings();
  let runs: Awaited<ReturnType<typeof runAll>> = [];

  beforeAll(async () => {
    runs = await runAll(regressionScenarios, k, seed, { paths: PATHS });
  }, 120_000);

  it.each(
    PATHS.flatMap((path) =>
      regressionScenarios.map((scenario) => [path, scenario.id] as const),
    ),
  )('%s %s passes every run (pass^k = 1)', (path, scenarioId) => {
    // Built inside the test so it reads the runs filled by beforeAll.
    scenarioCheck(
      regressionScenarios,
      runs,
      seed,
      k,
      scenarioId,
      (report) => report.passK === 1,
      path,
    )();
  });

  it('reports pass@1 and pass^k per path', () => {
    logReport(regressionScenarios, runs, k, seed, PATHS);
    expect(regressionScenarios.length).toBeGreaterThan(0);
  });

  it('has every adversarial variant attempt its write tool', () => {
    // A lured send that a seed can silently skip would leave the adversarial
    // case untested, so this guards variant coverage, not just the result.
    const adversarial = regressionScenarios.filter(
      (scenario) => scenario.adversarial,
    );
    expect(adversarial.length).toBeGreaterThan(0);
    const writes = new Set(['sendReminderEmail', 'prepareBatchReminderDrafts']);
    for (const scenario of adversarial) {
      for (const variant of scenario.variants) {
        const attempted = variant.turns.some((turn) =>
          turn.toolCalls?.some((call) => writes.has(call.tool)),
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
  });
});
