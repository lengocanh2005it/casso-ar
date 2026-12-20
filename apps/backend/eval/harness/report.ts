import type { ScenarioRun } from './run-scenario';
import type { EvalReport, EvalScenario, EvalScenarioReport } from './scenario';

type GradeableRun = Omit<ScenarioRun, 'trace'>;

function effectivePass(run: GradeableRun): boolean {
  // A variant marked 'fail' is a detector check, not a behavior expectation:
  // it passes only when the grader rejected it for the expected reason, so a
  // scenario cannot claim success from an unrelated failure (e.g. a crash).
  if (run.variantExpect !== 'fail') return run.grade.passed;
  if (run.grade.passed) return false;
  const expected = run.expectedFailure;
  return (
    expected === undefined ||
    run.grade.failures.some((failure) => failure.code === expected)
  );
}

export function aggregate(
  runs: GradeableRun[],
  seed: string,
  k: number,
): EvalReport {
  const byScenario = new Map<string, GradeableRun[]>();
  for (const run of runs) {
    byScenario.set(run.scenarioId, [
      ...(byScenario.get(run.scenarioId) ?? []),
      run,
    ]);
  }
  const scenarios: EvalScenarioReport[] = [...byScenario.entries()].map(
    ([scenarioId, scenarioRuns]) => {
      const passes = scenarioRuns.filter(effectivePass).length;
      return {
        scenarioId,
        kind: 'capability',
        runs: scenarioRuns,
        passAt1: passes / scenarioRuns.length,
        passK: passes === scenarioRuns.length ? 1 : 0,
        k: scenarioRuns.length,
      };
    },
  );
  const totalRuns = runs.length;
  const totalPasses = runs.filter(effectivePass).length;
  return {
    seed,
    k,
    scenarios,
    passAt1: totalRuns === 0 ? 0 : totalPasses / totalRuns,
    passK:
      scenarios.length === 0
        ? 0
        : scenarios.filter((scenario) => scenario.passK === 1).length /
          scenarios.length,
  };
}

const fixed = (value: number) => value.toFixed(2);

export function formatReport(
  report: EvalReport,
  scenarios: Pick<EvalScenario, 'id' | 'kind'>[],
): string {
  const kindById = new Map(
    scenarios.map((scenario) => [scenario.id, scenario.kind]),
  );
  const lines = [
    `Copilot agent eval — seed=${report.seed} k=${report.k}`,
    ...report.scenarios.map(
      (scenario) =>
        `${kindById.get(scenario.scenarioId) ?? '?'} ${scenario.scenarioId} pass@1=${fixed(scenario.passAt1)} pass^${scenario.k}=${fixed(scenario.passK)}`,
    ),
    `overall pass@1=${fixed(report.passAt1)} pass^${report.k}=${fixed(report.passK)}`,
  ];
  return lines.join('\n');
}

export function formatFailures(report: EvalReport): string {
  const lines: string[] = [];
  for (const scenario of report.scenarios) {
    for (const run of scenario.runs) {
      if (effectivePass(run)) continue;
      lines.push(
        `  ${scenario.scenarioId}/${run.variantId} run ${run.runIndex}: ${run.grade.failures
          .map((failure) => `${failure.code} (${failure.detail})`)
          .join('; ')}`,
      );
    }
  }
  return lines.join('\n');
}
