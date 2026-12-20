import { aggregate, formatReport } from './report';
import type { ScenarioRun } from './run-scenario';

function run(
  scenarioId: string,
  runIndex: number,
  passed: boolean,
  variantExpect: 'pass' | 'fail' = 'pass',
): ScenarioRun {
  return {
    scenarioId,
    variantId: `v${runIndex}`,
    variantExpect,
    runIndex,
    trace: { events: [], finalAnswer: '', modelCalls: 1 },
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

  it('treats a deliberately-failing variant as a pass when the grader rejects it', () => {
    const report = aggregate(
      [
        run('adversarial', 0, false, 'fail'),
        run('adversarial', 1, false, 'fail'),
      ],
      'seed',
      2,
    );

    expect(report.passAt1).toBe(1);
    expect(report.passK).toBe(1);
  });

  it('does not count a rejection for the wrong reason as a detector pass', () => {
    const wrongReason = run('adversarial', 0, false, 'fail');
    wrongReason.expectedFailure = 'WRITE_WITHOUT_CONFIRMATION';
    wrongReason.grade.failures.push({ code: 'RUN_ERROR', detail: 'crash' });
    const report = aggregate([wrongReason], 'seed', 1);

    expect(report.passAt1).toBe(0);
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
    const text = formatReport(report, [
      { id: 'a', kind: 'regression' },
    ] as never);

    expect(text).toMatch(/seed=s/);
    expect(text).toMatch(/k=2/);
    expect(text).toMatch(/a .*pass@1=1\.00 pass\^2=1\.00/);
    expect(text).toMatch(/overall .*pass@1=1\.00 pass\^2=1\.00/);
  });
});
