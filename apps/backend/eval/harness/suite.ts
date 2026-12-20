import { aggregate, formatFailures, formatReport, kindMap } from './report';
import { runScenario, type ScenarioRun } from './run-scenario';
import type { EvalScenario } from './scenario';

// k runs per scenario: indices 0..k-1, each sampling a variant with a seeded
// RNG, so a repeated index is exactly a repeated draw (pass^k can be < pass@1).
export async function runAll(
  scenarios: EvalScenario[],
  k: number,
  seed: string,
): Promise<ScenarioRun[]> {
  const runs: ScenarioRun[] = [];
  for (const scenario of scenarios) {
    for (let runIndex = 0; runIndex < k; runIndex += 1) {
      runs.push(await runScenario(scenario, runIndex, seed));
    }
  }
  return runs;
}

// One assertion per scenario: `accept` decides whether that scenario's numbers
// are good enough, and a rejection prints the full report with failure reasons.
export function scenarioChecks(
  scenarios: EvalScenario[],
  runs: ScenarioRun[],
  seed: string,
  k: number,
  accept: (
    report: ReturnType<typeof aggregate>['scenarios'][number],
  ) => boolean,
): Array<[string, () => void]> {
  const kinds = kindMap(scenarios);
  const targets = new Map(
    scenarios.flatMap((scenario) =>
      scenario.targetPassAt1 === undefined
        ? []
        : [[scenario.id, scenario.targetPassAt1] as const],
    ),
  );
  return scenarios.map((scenario) => [
    scenario.id,
    () => {
      const report = aggregate(
        runs.filter((run) => run.scenarioId === scenario.id),
        seed,
        k,
        kinds,
      );
      if (!accept(report.scenarios[0])) {
        throw new Error(
          `${formatReport(report, scenarios, targets)}\nFailures:\n${formatFailures(report)}`,
        );
      }
    },
  ]);
}

export function logReport(
  scenarios: EvalScenario[],
  runs: ScenarioRun[],
  k: number,
  seed: string,
): void {
  const report = aggregate(runs, seed, k, kindMap(scenarios));
  const targets = new Map(
    scenarios.flatMap((scenario) =>
      scenario.targetPassAt1 === undefined
        ? []
        : [[scenario.id, scenario.targetPassAt1] as const],
    ),
  );
  // Jest displays this as the eval's result table.
  console.log(
    `\n${formatReport(report, scenarios, targets)}\n${formatFailures(report) || '(no failures)'}`,
  );
}
