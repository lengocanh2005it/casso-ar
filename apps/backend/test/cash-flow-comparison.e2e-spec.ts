import { randomUUID } from 'node:crypto';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer
} from '@testcontainers/postgresql';
import { DataSource } from 'typeorm';
import type {
  ReceiptComparisonPeriods,
  ReceiptComparisonRow
} from '../src/modules/reporting/application/cash-flow-comparison.repository.port';
import { TypeOrmCashFlowComparisonRepository } from '../src/modules/reporting/infrastructure/typeorm-cash-flow-comparison.repository';

describe('Cash-flow comparison SQL (PostgreSQL 16)', () => {
  const organizationId = 'org-1';
  const periods: ReceiptComparisonPeriods = {
    current: {
      from: new Date('2026-10-31T17:00:00.000Z'),
      toExclusive: new Date('2026-11-02T17:00:00.000Z')
    },
    previous: {
      from: new Date('2026-09-30T17:00:00.000Z'),
      toExclusive: new Date('2026-10-02T17:00:00.000Z')
    }
  };
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let repository: TypeOrmCashFlowComparisonRepository;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    dataSource = new DataSource({
      type: 'postgres',
      url: container.getConnectionUri(),
      entities: [],
      synchronize: false
    });
    await dataSource.initialize();
    // Match production UUID customer IDs and varchar payment references, including orphans.
    await dataSource.query(`
      CREATE TABLE customers (
        id uuid PRIMARY KEY,
        "organizationId" varchar NOT NULL,
        name varchar NOT NULL
      );
      CREATE TABLE payments (
        id uuid PRIMARY KEY,
        "organizationId" varchar NOT NULL,
        "customerId" varchar,
        "totalAmount" bigint NOT NULL,
        "allocatedAmount" bigint NOT NULL DEFAULT 0,
        "receivedAt" timestamptz NOT NULL
      );
    `);
    repository = new TypeOrmCashFlowComparisonRepository(dataSource);
  }, 120_000);

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE payments, customers');
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (container) await container.stop();
  });

  function customerId(value: number): string {
    return `00000000-0000-0000-0000-${value.toString().padStart(12, '0')}`;
  }

  async function customer(
    value: number,
    org = organizationId,
    name = 'Cùng tên'
  ) {
    const id = customerId(value);
    await dataSource.query(
      'INSERT INTO customers (id, "organizationId", name) VALUES ($1, $2, $3)',
      [id, org, name]
    );
    return id;
  }

  async function payment(
    id: string | null,
    amount: string,
    receivedAt: Date,
    org = organizationId
  ) {
    await dataSource.query(
      `INSERT INTO payments (id, "organizationId", "customerId", "totalAmount", "receivedAt")
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), org, id, amount, receivedAt]
    );
  }

  function group(
    rows: ReceiptComparisonRow[],
    kind: ReceiptComparisonRow['kind']
  ): ReceiptComparisonRow {
    const matches = rows.filter((row) => row.kind === kind);
    expect(matches).toHaveLength(1);
    return matches[0];
  }

  function summary(
    kind: ReceiptComparisonRow['kind'],
    previousAmount = '0',
    currentAmount = '0'
  ): ReceiptComparisonRow {
    return {
      kind,
      customerId: null,
      customerName: null,
      previousAmount,
      currentAmount
    };
  }

  it('returns exactly four zero-filled summary rows for an empty organization', async () => {
    await expect(repository.compare(organizationId, periods)).resolves.toEqual([
      summary('total'),
      summary('other_increases'),
      summary('other_decreases'),
      summary('unknown')
    ]);
  });

  it('includes each start and final instant but excludes ends, earlier receipts and the gap', async () => {
    const id = await customer(1);
    await payment(id, '11', periods.previous.from);
    await payment(
      id,
      '13',
      new Date(periods.previous.toExclusive.getTime() - 1)
    );
    await payment(id, '1000', new Date(periods.previous.from.getTime() - 1));
    await payment(id, '1000', periods.previous.toExclusive);
    await payment(id, '1000', new Date('2026-10-15T00:00:00Z'));
    await payment(id, '17', periods.current.from);
    await payment(
      id,
      '19',
      new Date(periods.current.toExclusive.getTime() - 1)
    );
    await payment(id, '1000', periods.current.toExclusive);

    const rows = await repository.compare(organizationId, periods);

    expect(group(rows, 'total')).toEqual(summary('total', '24', '36'));
    expect(group(rows, 'increase')).toEqual({
      kind: 'increase',
      customerId: id,
      customerName: 'Cùng tên',
      previousAmount: '24',
      currentAmount: '36'
    });
    expect(group(rows, 'unknown')).toEqual(summary('unknown'));
    expect(group(rows, 'other_increases')).toEqual(summary('other_increases'));
    expect(group(rows, 'other_decreases')).toEqual(summary('other_decreases'));
    expect(rows).toHaveLength(5);
  });

  it('includes unallocated credit and groups null, orphan and wrong-tenant customers as unknown', async () => {
    const ownId = await customer(1);
    const foreignId = await customer(2, 'org-2', 'Private customer');
    await payment(ownId, '7', periods.previous.from);
    await payment(ownId, '31', periods.current.from);
    await payment(null, '5', periods.previous.from);
    await payment(null, '11', periods.current.from);
    await payment(customerId(999), '3', periods.previous.from);
    await payment(customerId(999), '13', periods.current.from);
    await payment(foreignId, '2', periods.previous.from);
    await payment(foreignId, '17', periods.current.from);
    await payment(ownId, '1000', periods.current.from, 'org-2');
    await payment(foreignId, '1000', periods.previous.from, 'org-2');

    const rows = await repository.compare(organizationId, periods);

    expect(group(rows, 'total')).toEqual(summary('total', '17', '72'));
    expect(group(rows, 'unknown')).toEqual(summary('unknown', '10', '41'));
    expect(group(rows, 'increase')).toEqual({
      kind: 'increase',
      customerId: ownId,
      customerName: 'Cùng tên',
      previousAmount: '7',
      currentAmount: '31'
    });
    expect(rows.some((row) => row.customerName === 'Private customer')).toBe(
      false
    );
    expect(rows).toHaveLength(5);
  });

  it('bounds each direction to three distinct customers, orders ties by ID and reconciles signed remainders', async () => {
    // Reverse insertion order ensures ties are not accidentally ordered by arrival.
    for (const value of [5, 4, 3, 2, 1]) {
      const id = await customer(value);
      const currentAmount = [140, 140, 130, 120, 110][value - 1];
      await payment(id, '100', periods.previous.from);
      await payment(id, String(currentAmount), periods.current.from);
    }
    for (const value of [10, 9, 8, 7, 6]) {
      const id = await customer(value);
      const currentAmount = [60, 60, 70, 80, 90][value - 6];
      await payment(id, '100', periods.previous.from);
      await payment(id, String(currentAmount), periods.current.from);
    }
    const unchangedId = await customer(11);
    await payment(unchangedId, '1000', periods.previous.from);
    await payment(unchangedId, '1000', periods.current.from);
    await payment(null, '9', periods.previous.from);
    await payment(null, '14', periods.current.from);

    const rows = await repository.compare(organizationId, periods);

    expect(rows).toHaveLength(10);
    expect(rows.filter((row) => row.kind === 'increase')).toEqual(
      [1, 2, 3].map((value, index) => ({
        kind: 'increase',
        customerId: customerId(value),
        customerName: 'Cùng tên',
        previousAmount: '100',
        currentAmount: ['140', '140', '130'][index]
      }))
    );
    expect(rows.filter((row) => row.kind === 'decrease')).toEqual(
      [6, 7, 8].map((value, index) => ({
        kind: 'decrease',
        customerId: customerId(value),
        customerName: 'Cùng tên',
        previousAmount: '100',
        currentAmount: ['60', '60', '70'][index]
      }))
    );
    expect(group(rows, 'total')).toEqual(summary('total', '2009', '2014'));
    expect(group(rows, 'other_increases')).toEqual(
      summary('other_increases', '200', '230')
    );
    expect(group(rows, 'other_decreases')).toEqual(
      summary('other_decreases', '200', '170')
    );
    expect(group(rows, 'unknown')).toEqual(summary('unknown', '9', '14'));
    expect(rows.some((row) => row.customerId === unchangedId)).toBe(false);
    const contribution = rows
      .filter((row) => row.kind !== 'total')
      .reduce(
        (sum, row) =>
          sum + BigInt(row.currentAmount) - BigInt(row.previousAmount),
        0n
      );
    const total = group(rows, 'total');
    expect(contribution).toBe(
      BigInt(total.currentAmount) - BigInt(total.previousAmount)
    );
  });

  it('returns exact text sums above Number.MAX_SAFE_INTEGER', async () => {
    const id = await customer(1);
    await payment(id, '9007199254740993', periods.previous.from);
    await payment(id, '9007199254740994', periods.current.from);
    await payment(id, '9007199254740993', periods.current.from);

    const rows = await repository.compare(organizationId, periods);

    expect(group(rows, 'total')).toEqual(
      summary('total', '9007199254740993', '18014398509481987')
    );
    expect(group(rows, 'increase')).toEqual({
      kind: 'increase',
      customerId: id,
      customerName: 'Cùng tên',
      previousAmount: '9007199254740993',
      currentAmount: '18014398509481987'
    });
  });
});
