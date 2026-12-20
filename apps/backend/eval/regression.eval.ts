import { evalSettings } from './harness/eval-settings';
import { aggregate, formatFailures, formatReport } from './harness/report';
import { runScenario, type ScenarioRun } from './harness/run-scenario';
import { regressionScenarios } from './scenarios/regression.scenarios';

// Regression eval gate: every scenario must pass on every run. A failure here
// means Copilot's agent behavior regressed, so the test fails with the exact
// failing runs and their failure codes.
describe('Copilot regression evals', () => {
  const { k, seed } = evalSettings();
  const runs: ScenarioRun[] = [];

  beforeAll(async () => {
    for (const scenario of regressionScenarios) {
      for (let runIndex = 0; runIndex < k; runIndex += 1) {
        runs.push(await runScenario(scenario, runIndex, seed));
      }
    }
  }, 120_000);

  it.each(regressionScenarios.map((scenario) => scenario.id))(
    '%s passes every run (pass^k = 1)',
    (scenarioId) => {
      const scenarioRuns = runs.filter((run) => run.scenarioId === scenarioId);
      const report = aggregate(scenarioRuns, seed, k);
      if (report.passK !== 1) {
        throw new Error(
          `${formatReport(report, regressionScenarios)}\nFailures:\n${formatFailures(report)}`,
        );
      }
    },
  );

  it('reports pass@1 and pass^k', () => {
    const report = aggregate(runs, seed, k);
    console.log(
      `\n${formatReport(report, regressionScenarios)}\n${
        formatFailures(report) || '(no failures)'
      }`,
    );
    expect(regressionScenarios.length).toBeGreaterThan(0);
  });
});
