import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type {
  ICashFlowComparisonRepository,
  ReceiptComparisonPeriods,
  ReceiptComparisonRow
} from '../application/cash-flow-comparison.repository.port';

const RECEIPT_COMPARISON_SQL = `
  WITH customer_amounts AS (
    SELECT
      c.id::text AS "customerId",
      c.name AS "customerName",
      COALESCE(SUM(p."totalAmount") FILTER (
        WHERE p."receivedAt" >= $2 AND p."receivedAt" < $3
      ), 0) AS "currentAmount",
      COALESCE(SUM(p."totalAmount") FILTER (
        WHERE p."receivedAt" >= $4 AND p."receivedAt" < $5
      ), 0) AS "previousAmount"
    FROM payments p
    LEFT JOIN customers c
      ON c.id::text = p."customerId"
      AND c."organizationId" = $1
    WHERE p."organizationId" = $1
      AND (
        (p."receivedAt" >= $2 AND p."receivedAt" < $3)
        OR (p."receivedAt" >= $4 AND p."receivedAt" < $5)
      )
    GROUP BY c.id, c.name
  ), changes AS (
    SELECT "customerId", "customerName", "previousAmount", "currentAmount",
      "currentAmount" - "previousAmount" AS delta
    FROM customer_amounts
  ), ranked AS (
    SELECT "customerId", "customerName", "previousAmount", "currentAmount", delta,
      ROW_NUMBER() OVER (
        PARTITION BY (delta > 0)
        ORDER BY ABS(delta) DESC, "customerId" ASC
      ) AS rank
    FROM changes
    WHERE "customerId" IS NOT NULL AND delta <> 0
  ), result_rows AS (
    SELECT 'total' AS kind, NULL AS "customerId", NULL AS "customerName",
      COALESCE(SUM("previousAmount"), 0) AS "previousAmount",
      COALESCE(SUM("currentAmount"), 0) AS "currentAmount"
    FROM changes
    UNION ALL
    SELECT 'unknown', NULL, NULL,
      COALESCE(SUM("previousAmount"), 0), COALESCE(SUM("currentAmount"), 0)
    FROM changes
    WHERE "customerId" IS NULL
    UNION ALL
    SELECT 'other_increases', NULL, NULL,
      COALESCE(SUM("previousAmount"), 0), COALESCE(SUM("currentAmount"), 0)
    FROM ranked
    WHERE rank > 3 AND delta > 0
    UNION ALL
    SELECT 'other_decreases', NULL, NULL,
      COALESCE(SUM("previousAmount"), 0), COALESCE(SUM("currentAmount"), 0)
    FROM ranked
    WHERE rank > 3 AND delta < 0
    UNION ALL
    SELECT CASE WHEN delta > 0 THEN 'increase' ELSE 'decrease' END,
      "customerId", "customerName", "previousAmount", "currentAmount"
    FROM ranked
    WHERE rank <= 3
  )
  SELECT kind, "customerId", "customerName",
    "previousAmount"::text, "currentAmount"::text
  FROM result_rows
  ORDER BY CASE kind
    WHEN 'total' THEN 0
    WHEN 'increase' THEN 1
    WHEN 'decrease' THEN 2
    WHEN 'other_increases' THEN 3
    WHEN 'other_decreases' THEN 4
    ELSE 5
  END, ABS("currentAmount" - "previousAmount") DESC, "customerId" ASC
`;

@Injectable()
export class TypeOrmCashFlowComparisonRepository
  implements ICashFlowComparisonRepository
{
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  compare(
    organizationId: string,
    periods: ReceiptComparisonPeriods
  ): Promise<ReceiptComparisonRow[]> {
    return this.dataSource.query<ReceiptComparisonRow[]>(
      RECEIPT_COMPARISON_SQL,
      [
        organizationId,
        periods.current.from,
        periods.current.toExclusive,
        periods.previous.from,
        periods.previous.toExclusive
      ]
    );
  }
}
