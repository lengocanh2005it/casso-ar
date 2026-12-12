import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  type GuidedReminderCustomer,
  type GuidedReminderCustomerQuery,
  type GuidedReminderPage,
  type GuidedReminderReceivable,
  type GuidedReminderReceivableQuery,
  type IGuidedReminderRepository,
} from '../application/guided-reminder-repository.port';

interface CustomerRow {
  id: string;
  name: string;
  email: string;
  eligibleReceivableCount: number;
}

interface ReceivableRow {
  id: string;
  customerId: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: Date;
  status: GuidedReminderReceivable['status'];
  isDisputed: boolean;
}

@Injectable()
export class TypeOrmGuidedReminderRepository
  implements IGuidedReminderRepository
{
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listCustomers(
    query: GuidedReminderCustomerQuery,
  ): Promise<GuidedReminderPage<GuidedReminderCustomer>> {
    const search = query.search?.trim() || null;
    const searchPattern = search ? `%${search}%` : null;
    const offset = (query.page - 1) * query.limit;
    const values = [
      query.organizationId,
      query.salesRepresentativeId ?? null,
      searchPattern,
      query.limit,
      offset,
    ];
    const rows = await this.dataSource.query<CustomerRow[]>(
      `
        SELECT
          c."id"::text AS "id",
          c."name" AS "name",
          c."email" AS "email",
          COUNT(r."id")::int AS "eligibleReceivableCount"
        FROM "customers" c
        INNER JOIN "receivables" r
          ON r."organizationId" = c."organizationId"
          AND r."customerId" = c."id"::text
          AND r."status" IN ('OPEN', 'PARTIALLY_PAID')
          AND r."originalAmount" > r."paidAmount"
        LEFT JOIN "disputes" d
          ON d."organizationId" = r."organizationId"
          AND d."receivableId" = r."id"::text
          AND d."status" = 'OPEN'
        WHERE c."organizationId" = $1
          AND btrim(c."email") <> ''
          AND d."id" IS NULL
          AND ($2::text IS NULL OR r."salesRepresentativeId" = $2)
          AND (
            $3::text IS NULL
            OR c."name" ILIKE $3
            OR c."taxCode" ILIKE $3
            OR c."email" ILIKE $3
          )
        GROUP BY c."id", c."name", c."email"
        ORDER BY c."name" ASC, c."id" ASC
        LIMIT $4 OFFSET $5
      `,
      values,
    );
    const countRows = await this.dataSource.query<Array<{ count: number }>>(
      `
        SELECT COUNT(DISTINCT c."id")::int AS "count"
        FROM "customers" c
        INNER JOIN "receivables" r
          ON r."organizationId" = c."organizationId"
          AND r."customerId" = c."id"::text
          AND r."status" IN ('OPEN', 'PARTIALLY_PAID')
          AND r."originalAmount" > r."paidAmount"
        LEFT JOIN "disputes" d
          ON d."organizationId" = r."organizationId"
          AND d."receivableId" = r."id"::text
          AND d."status" = 'OPEN'
        WHERE c."organizationId" = $1
          AND btrim(c."email") <> ''
          AND d."id" IS NULL
          AND ($2::text IS NULL OR r."salesRepresentativeId" = $2)
          AND (
            $3::text IS NULL
            OR c."name" ILIKE $3
            OR c."taxCode" ILIKE $3
            OR c."email" ILIKE $3
          )
      `,
      values.slice(0, 3),
    );

    return {
      items: rows,
      total: Number(countRows[0]?.count ?? 0),
      page: query.page,
      limit: query.limit,
    };
  }

  async listReceivables(
    query: GuidedReminderReceivableQuery,
  ): Promise<GuidedReminderPage<GuidedReminderReceivable>> {
    const search = query.search?.trim() || null;
    const searchPattern = search ? `%${search}%` : null;
    const offset = (query.page - 1) * query.limit;
    const values = [
      query.organizationId,
      query.customerId,
      query.salesRepresentativeId ?? null,
      searchPattern,
      query.limit,
      offset,
    ];
    const rows = await this.dataSource.query<ReceivableRow[]>(
      `
        SELECT
          r."id"::text AS "id",
          r."customerId"::text AS "customerId",
          i."invoiceNumber" AS "invoiceNumber",
          (r."originalAmount" - r."paidAmount")::bigint AS "remainingAmount",
          r."dueDate" AS "dueDate",
          r."status" AS "status",
          (d."id" IS NOT NULL) AS "isDisputed"
        FROM "receivables" r
        LEFT JOIN "invoices" i
          ON i."organizationId" = r."organizationId"
          AND i."id"::text = r."invoiceId"
        LEFT JOIN "disputes" d
          ON d."organizationId" = r."organizationId"
          AND d."receivableId" = r."id"::text
          AND d."status" = 'OPEN'
        WHERE r."organizationId" = $1
          AND r."customerId" = $2
          AND r."status" IN ('OPEN', 'PARTIALLY_PAID')
          AND r."originalAmount" > r."paidAmount"
          AND d."id" IS NULL
          AND ($3::text IS NULL OR r."salesRepresentativeId" = $3)
          AND ($4::text IS NULL OR i."invoiceNumber" ILIKE $4)
        ORDER BY r."dueDate" ASC, r."id" ASC
        LIMIT $5 OFFSET $6
      `,
      values,
    );
    const countRows = await this.dataSource.query<Array<{ count: number }>>(
      `
        SELECT COUNT(*)::int AS "count"
        FROM "receivables" r
        LEFT JOIN "invoices" i
          ON i."organizationId" = r."organizationId"
          AND i."id"::text = r."invoiceId"
        LEFT JOIN "disputes" d
          ON d."organizationId" = r."organizationId"
          AND d."receivableId" = r."id"::text
          AND d."status" = 'OPEN'
        WHERE r."organizationId" = $1
          AND r."customerId" = $2
          AND r."status" IN ('OPEN', 'PARTIALLY_PAID')
          AND r."originalAmount" > r."paidAmount"
          AND d."id" IS NULL
          AND ($3::text IS NULL OR r."salesRepresentativeId" = $3)
          AND ($4::text IS NULL OR i."invoiceNumber" ILIKE $4)
      `,
      values.slice(0, 4),
    );

    return {
      items: rows,
      total: Number(countRows[0]?.count ?? 0),
      page: query.page,
      limit: query.limit,
    };
  }
}
