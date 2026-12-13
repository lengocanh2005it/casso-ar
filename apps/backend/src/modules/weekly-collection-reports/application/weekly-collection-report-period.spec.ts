import { buildPreviousWeekPeriod } from './weekly-collection-report-period';

describe('buildPreviousWeekPeriod', () => {
  it('builds the previous local Monday-to-Monday period at the Monday cron time', () => {
    const period = buildPreviousWeekPeriod(
      new Date('2026-12-14T01:00:00.000Z'),
    );

    expect(period.weekStart).toBe('2026-12-07');
    expect(period.weekEnd).toBe('2026-12-14');
    expect(period.from).toEqual(new Date('2026-12-06T17:00:00.000Z'));
    expect(period.toExclusive).toEqual(new Date('2026-12-13T17:00:00.000Z'));
  });

  it('uses the local week boundary when UTC is still Sunday', () => {
    const period = buildPreviousWeekPeriod(
      new Date('2026-12-13T16:59:59.999Z'),
    );

    expect(period.weekStart).toBe('2026-11-30');
    expect(period.weekEnd).toBe('2026-12-07');
  });

  it('always covers exactly seven days', () => {
    const period = buildPreviousWeekPeriod(
      new Date('2026-12-14T01:00:00.000Z'),
    );

    expect(period.toExclusive.getTime() - period.from.getTime()).toBe(
      7 * 24 * 60 * 60 * 1000,
    );
  });
});
