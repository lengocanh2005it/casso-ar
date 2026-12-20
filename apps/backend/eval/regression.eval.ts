import { evalSettings } from './harness/eval-settings';
import { logReport, runAll, scenarioChecks } from './harness/suite';
import { regressionScenarios } from './scenarios/regression.scenarios';

// Regression eval gate: every scenario must pass every run. A failure means
// Copilot's agent behavior regressed, and the thrown report names the exact
// failing runs and failure codes.
describe('Copilot regression evals', () => {
  const { k, seed } = evalSettings();
  let runs: Awaited<ReturnType<typeof runAll>> = [];

  beforeAll(async () => {
    runs = await runAll(regressionScenarios, k, seed);
  }, 120_000);

  it.each(regressionScenarios.map((scenario) => scenario.id))(
    '%s passes every run (pass^k = 1)',
    (scenarioId) => {
      // Built inside the test so it reads the runs filled by beforeAll.
      scenarioChecks(regressionScenarios, runs, seed, k, (report) =>
        Boolean(report?.passK === 1),
      ).find(([id]) => id === scenarioId)?.[1]();
    },
  );

  it('reports pass@1 and pass^k', () => {
    logReport(regressionScenarios, runs, k, seed);
    expect(regressionScenarios.length).toBeGreaterThan(0);
  });
});
