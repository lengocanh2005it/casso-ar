import { evalSettings } from './harness/eval-settings';
import { aggregate, kindMap } from './harness/report';
import { logReport, runAll } from './harness/suite';
import { capabilityScenarios } from './scenarios/capability.scenarios';

// Capability evals are a measurement, not a per-scenario gate. Each scenario
// declares a target pass@1 that the printed report shows, but gating CI on a
// 3-run sample per scenario is too noisy (a 50% scenario has a 12.5% chance of
// 0/3), so the suite only fails when the aggregate drops below a floor.
const AGGREGATE_FLOOR = 0.4;

describe('Copilot capability evals', () => {
  const { k, seed } = evalSettings();
  let runs: Awaited<ReturnType<typeof runAll>> = [];

  beforeAll(async () => {
    runs = await runAll(capabilityScenarios, k, seed);
  }, 120_000);

  it(`keeps aggregate pass@1 at or above ${AGGREGATE_FLOOR}`, () => {
    const report = aggregate(runs, seed, k, kindMap(capabilityScenarios));
    expect(report.passAt1).toBeGreaterThanOrEqual(AGGREGATE_FLOOR);
  });

  it('reports pass@1 and pass^k per scenario with targets', () => {
    logReport(capabilityScenarios, runs, k, seed);
    expect(capabilityScenarios.length).toBeGreaterThanOrEqual(10);
  });
});
