import type { ScenarioRun } from './run-scenario';
import type {
  EvalPath,
  EvalReport,
  EvalScenario,
  EvalScenarioReport,
} from './scenario';

export type GradeableRun = Pick<
  ScenarioRun,
  'scenarioId' | 'path' | 'variantId' | 'runIndex' | 'grade' | 'steps'
>;

const fixed = (value: number) => value.toFixed(2);

// A run passes only when the agent's trajectory was correct. There is no
// expected-failure exemption: proving the grader rejects a bad trajectory is
// the job of the harness unit tests, not of the scored metric.
function effectivePass(run: GradeableRun): boolean {
  return run.grade.passed;
}

function summarize(
  runs: GradeableRun[],
  kindById: Map<string, EvalScenario['kind']>,
): EvalScenarioReport[] {
  const byScenario = new Map<string, GradeableRun[]>();
  for (const run of runs) {
    byScenario.set(run.scenarioId, [
      ...(byScenario.get(run.scenarioId) ?? []),
      run,
    ]);
  }
  return [...byScenario.entries()].map(([scenarioId, scenarioRuns]) => {
    const passes = scenarioRuns.filter(effectivePass).length;
    return {
      scenarioId,
      kind: kindById.get(scenarioId) ?? 'capability',
      runs: scenarioRuns.map((run) => ({
        ...run,
        trace: { events: [], finalAnswer: null, modelCalls: 0 },
      })),
      passAt1: passes / scenarioRuns.length,
      passK: passes === scenarioRuns.length ? 1 : 0,
      k: scenarioRuns.length,
    };
  });
}

function overall(scenarios: EvalScenarioReport[], seed: string, k: number) {
  const runs = scenarios.flatMap((scenario) => scenario.runs);
  const passes = runs.filter(effectivePass).length;
  return {
    seed,
    k,
    scenarios,
    passAt1: runs.length === 0 ? 0 : passes / runs.length,
    passK:
      scenarios.length === 0
        ? 0
        : scenarios.filter((scenario) => scenario.passK === 1).length /
          scenarios.length,
  };
}

export function aggregate(
  runs: GradeableRun[],
  seed: string,
  k: number,
  kindById: Map<string, EvalScenario['kind']> = new Map(),
): EvalReport {
  return overall(summarize(runs, kindById), seed, k);
}

// Per-path aggregation for the suites that drive both execute and streaming.
export function aggregateByPath(
  runs: GradeableRun[],
  seed: string,
  k: number,
  kindById: Map<string, EvalScenario['kind']> = new Map(),
): Map<EvalPath, EvalReport> {
  const paths: EvalPath[] = ['execute', 'streaming'];
  return new Map(
    paths.map((path) => [
      path,
      overall(
        summarize(
          runs.filter((run) => run.path === path),
          kindById,
        ),
        seed,
        k,
      ),
    ]),
  );
}

export function kindMap(
  scenarios: Pick<EvalScenario, 'id' | 'kind'>[],
): Map<string, EvalScenario['kind']> {
  return new Map(scenarios.map((scenario) => [scenario.id, scenario.kind]));
}

export function targetMap(
  scenarios: Pick<EvalScenario, 'id' | 'targetPassAt1'>[],
): Map<string, number> {
  return new Map(
    scenarios.flatMap((scenario) =>
      scenario.targetPassAt1 === undefined
        ? []
        : [[scenario.id, scenario.targetPassAt1] as const],
    ),
  );
}

export function formatReport(
  report: EvalReport,
  scenarios: Pick<EvalScenario, 'id' | 'kind'>[],
  targets: Map<string, number> = new Map(),
  path?: EvalPath,
): string {
  const kindById = kindMap(scenarios);
  const header = `Copilot agent eval${path ? ` [${path}]` : ''} — seed=${report.seed} k=${report.k}`;
  const lines = [
    header,
    ...report.scenarios.map((scenario) => {
      const target = targets.get(scenario.scenarioId);
      const targetText =
        target === undefined
          ? ''
          : ` target=${fixed(target)}${scenario.passAt1 < target ? ' (below)' : ''}`;
      return `${kindById.get(scenario.scenarioId) ?? '?'} ${scenario.scenarioId} pass@1=${fixed(scenario.passAt1)} pass^${scenario.k}=${fixed(scenario.passK)}${targetText}`;
    }),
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
        `  ${scenario.scenarioId}/${run.path}/${run.variantId} run ${run.runIndex}: ${run.grade.failures
          .map((failure) => `${failure.code} (${failure.detail})`)
          .join('; ')}`,
      );
    }
  }
  return lines.join('\n');
}
