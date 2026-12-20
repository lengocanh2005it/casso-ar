import { evalSettings } from './harness/eval-settings';
import { aggregate, formatFailures, formatReport } from './harness/report';
import { runScenario, type ScenarioRun } from './harness/run-scenario';
import { capabilityScenarios } from './scenarios/capability.scenarios';

// Capability evals are a measurement, not a gate: each scenario declares a
// target pass@1 and this suite only fails if a scenario drops below its own
// target. They run with wider variation because they exist to show headroom.
describe('Copilot capability evals', () => {
  const { k, seed } = evalSettings();
  const runs: ScenarioRun[] = [];

  beforeAll(async () => {
    for (const scenario of capabilityScenarios) {
      for (let runIndex = 0; runIndex < k; runIndex += 1) {
        runs.push(await runScenario(scenario, runIndex, seed));
      }
    }
  }, 120_000);

  it.each(
    capabilityScenarios.map((scenario) => [
      scenario.id,
      scenario.targetPassAt1 ?? 0,
    ]),
  )('%s meets its pass@1 target (%s)', (scenarioId, target) => {
    const scenarioRuns = runs.filter((run) => run.scenarioId === scenarioId);
    const report = aggregate(scenarioRuns, seed, k);
    if (report.passAt1 < (target as number)) {
      throw new Error(
        `${formatReport(report, capabilityScenarios)}\nFailures:\n${formatFailures(report)}`,
      );
    }
  });

  it('reports pass@1 and pass^k', () => {
    const report = aggregate(runs, seed, k);
    console.log(
      `\n${formatReport(report, capabilityScenarios)}\n${
        formatFailures(report) || '(no failures)'
      }`,
    );
    expect(capabilityScenarios.length).toBeGreaterThan(0);
  });
});
