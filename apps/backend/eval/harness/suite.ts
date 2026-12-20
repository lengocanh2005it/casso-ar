import {
  aggregate,
  aggregateByPath,
  formatFailures,
  formatReport,
  type GradeableRun,
  kindMap,
  targetMap,
} from './report';
import { runScenario, type ScenarioRun } from './run-scenario';
import type { EvalPath, EvalScenario, EvalScenarioReport } from './scenario';

export interface SuiteOptions {
  // Paths to drive every scenario through. Both share the production send
  // gate but consume model output differently.
  paths?: EvalPath[];
}

// k runs per scenario per path: indices 0..k-1, each sampling a variant with a
// seeded RNG, so a repeated index is exactly a repeated draw (pass^k can be
// below pass@1).
export async function runAll(
  scenarios: EvalScenario[],
  k: number,
  seed: string,
  options: SuiteOptions = {},
): Promise<ScenarioRun[]> {
  const paths = options.paths ?? ['execute'];
  const runs: ScenarioRun[] = [];
  for (const path of paths) {
    for (const scenario of scenarios) {
      for (let runIndex = 0; runIndex < k; runIndex += 1) {
        runs.push(await runScenario(scenario, runIndex, seed, { path }));
      }
    }
  }
  return runs;
}

// The check for one scenario: fails loudly when the scenario id is unknown
// (a silently missing check would let a renamed id pass).
export function scenarioCheck(
  scenarios: EvalScenario[],
  runs: ScenarioRun[],
  seed: string,
  k: number,
  scenarioId: string,
  accept: (report: EvalScenarioReport) => boolean,
  path?: EvalPath,
): () => void {
  const scenario = scenarios.find((candidate) => candidate.id === scenarioId);
  if (!scenario) {
    throw new Error(`Unknown eval scenario "${scenarioId}"`);
  }
  return () => {
    const selected: GradeableRun[] =
      path === undefined ? runs : runs.filter((run) => run.path === path);
    const report = aggregate(
      selected.filter((run) => run.scenarioId === scenarioId),
      seed,
      k,
      kindMap(scenarios),
    );
    const result = report.scenarios[0];
    if (!result || !accept(result)) {
      throw new Error(
        `${formatReport(report, scenarios, targetMap(scenarios), path)}\nFailures:\n${formatFailures(report)}`,
      );
    }
  };
}

export function logReport(
  scenarios: EvalScenario[],
  runs: ScenarioRun[],
  k: number,
  seed: string,
  paths: EvalPath[] = ['execute'],
): void {
  const kinds = kindMap(scenarios);
  const targets = targetMap(scenarios);
  const reports =
    paths.length === 1
      ? [[paths[0], aggregate(runs, seed, k, kinds)] as const]
      : [...aggregateByPath(runs, seed, k, kinds).entries()];
  // process.stdout.write, not console.log: Jest buffers console output and
  // only prints it for a single test file, so a multi-suite run (test:eval)
  // would show no report at all.
  process.stdout.write(
    `${reports
      .map(
        ([path, report]) =>
          `\n${formatReport(report, scenarios, targets, path)}\n${formatFailures(report) || '(no failures)'}`,
      )
      .join('\n')}\n`,
  );
}
