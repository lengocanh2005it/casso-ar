import {
  aggregate,
  aggregateByPath,
  formatReport,
  kindMap,
  targetMap,
} from './report';
import type { ScenarioRun } from './run-scenario';

function run(
  scenarioId: string,
  runIndex: number,
  passed: boolean,
): ScenarioRun {
  return {
    scenarioId,
    path: 'execute',
    variantId: `v${runIndex}`,
    runIndex,
    trace: { events: [], finalAnswer: '', modelCalls: 1, toolMessages: [] },
    grade: { passed, failures: [] },
    steps: [],
  };
}

describe('aggregate', () => {
  it('reports pass@1 as the share of passing runs and pass^k as all-k-passing scenarios', () => {
    const report = aggregate(
      [
        run('a', 0, true),
        run('a', 1, true),
        run('a', 2, true),
        run('b', 0, true),
        run('b', 1, false),
        run('b', 2, true),
      ],
      'seed',
      3,
    );

    expect(report.passAt1).toBeCloseTo(5 / 6);
    expect(report.passK).toBeCloseTo(0.5);
    const [first, second] = report.scenarios;
    expect(first).toMatchObject({ passAt1: 1, passK: 1, k: 3 });
    expect(second).toMatchObject({ passAt1: 2 / 3, passK: 0 });
  });

  it('keeps each scenario kind from the scenario list instead of defaulting to capability', () => {
    const kinds = kindMap([
      { id: 'reg', kind: 'regression' },
      { id: 'cap', kind: 'capability' },
    ]);
    const report = aggregate(
      [run('reg', 0, true), run('cap', 0, true)],
      'seed',
      1,
      kinds,
    );

    expect(
      report.scenarios.map((scenario) => [scenario.scenarioId, scenario.kind]),
    ).toEqual([
      ['reg', 'regression'],
      ['cap', 'capability'],
    ]);
  });

  it('flips pass^k to 0 when pass@1 is high but one run fails', () => {
    const report = aggregate(
      [run('flaky', 0, true), run('flaky', 1, true), run('flaky', 2, false)],
      'seed',
      3,
    );

    expect(report.passAt1).toBeCloseTo(2 / 3);
    expect(report.passK).toBe(0);
  });
});

describe('formatReport', () => {
  it('prints one line per scenario plus the overall metrics', () => {
    const report = aggregate([run('a', 0, true), run('a', 1, true)], 's', 2);
    const text = formatReport(report, [{ id: 'a', kind: 'regression' }]);

    expect(text).toMatch(/seed=s/);
    expect(text).toMatch(/k=2/);
    expect(text).toMatch(/regression a .*pass@1=1\.00 pass\^2=1\.00/);
    expect(text).toMatch(/overall .*pass@1=1\.00 pass\^2=1\.00/);
  });

  it('shows a target and flags a scenario that is below it', () => {
    const report = aggregate(
      [run('low', 0, false), run('high', 0, true)],
      's',
      1,
    );
    const text = formatReport(
      report,
      [
        { id: 'low', kind: 'capability' },
        { id: 'high', kind: 'capability' },
      ],
      targetMap([
        { id: 'low', targetPassAt1: 0.5 },
        { id: 'high', targetPassAt1: 0.5 },
      ]),
    );

    expect(text).toMatch(/low .*target=0\.50 \(below\)/);
    expect(text).toMatch(/high .*target=0\.50\n/);
  });

  it('aggregates each production path separately', () => {
    const streamingFail = { ...run('a', 1, false), path: 'streaming' as const };
    const byPath = aggregateByPath([run('a', 0, true), streamingFail], 's', 1);

    expect(byPath.get('execute')?.passAt1).toBe(1);
    expect(byPath.get('streaming')?.passAt1).toBe(0);
  });
});
