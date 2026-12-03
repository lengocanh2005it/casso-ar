import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, FindOptionsSelect, Repository } from 'typeorm';
import { In, IsNull } from 'typeorm';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { IPaymentAllocationRepository } from '../application/payment-allocation-repository.port';
import { PaymentAllocation } from '../domain/payment-allocation';
import { PaymentAllocationOrmEntity } from './payment-allocation.orm-entity';

const PAYMENT_ALLOCATION_SELECT = {
  id: true,
  organizationId: true,
  paymentId: true,
  receivableId: true,
  allocatedAmount: true,
  allocatedAt: true,
  allocatedByUserId: true,
  deletedAt: true,
  deletedByUserId: true,
  undoReason: true,
  createdAt: true,
} satisfies FindOptionsSelect<PaymentAllocationOrmEntity>;

// Explicit domain → ORM translation: the compiler checks every field, so a
// drift between the two shapes fails here instead of being cast away.
function toOrm(allocation: PaymentAllocation): PaymentAllocationOrmEntity {
  return {
    id: allocation.id,
    organizationId: allocation.organizationId,
    paymentId: allocation.paymentId,
    receivableId: allocation.receivableId,
    allocatedAmount: allocation.allocatedAmount,
    allocatedAt: allocation.allocatedAt,
    allocatedByUserId: allocation.allocatedByUserId,
    deletedAt: allocation.deletedAt,
    deletedByUserId: allocation.deletedByUserId,
    undoReason: allocation.undoReason,
    createdAt: allocation.createdAt,
  };
}

// The `pg` driver returns `bigint` columns as strings (to avoid silent
// precision loss above Number.MAX_SAFE_INTEGER), so `allocatedAmount` must
// be coerced back to number before reaching the domain layer — otherwise
// PaymentAllocation.undo()'s downstream Payment.withRemovedAllocation()/
// Receivable.removePaymentAllocation() calls reject it as a non-integer.
function fromOrm(row: PaymentAllocationOrmEntity): PaymentAllocation {
  return new PaymentAllocation({
    ...row,
    allocatedAmount: Number(row.allocatedAmount),
  });
}

@Injectable()
export class TypeOrmPaymentAllocationRepository
  extends BaseRepository<PaymentAllocationOrmEntity>
  implements IPaymentAllocationRepository
{
  constructor(
    @InjectRepository(PaymentAllocationOrmEntity)
    repo: Repository<PaymentAllocationOrmEntity>,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<PaymentAllocation | null> {
    const row = await manager.findOne(PaymentAllocationOrmEntity, {
      where: { id, organizationId: this.tenantContext.getOrganizationId() },
      lock: { mode: 'pessimistic_write' },
    });
    return row ? fromOrm(row) : null;
  }

  async save(
    allocation: PaymentAllocation,
    manager: EntityManager,
  ): Promise<void> {
    if (allocation.organizationId !== this.tenantContext.getOrganizationId()) {
      throw new Error('TENANT_MISMATCH');
    }
    await manager
      .getRepository(PaymentAllocationOrmEntity)
      .save(toOrm(allocation));
  }

  async findByReceivableId(receivableId: string): Promise<PaymentAllocation[]> {
    const organizationId = this.tenantContext.getOrganizationId();
    const rows = await this.ormRepo.find({
      where: { receivableId, organizationId, deletedAt: IsNull() },
      order: { allocatedAt: 'ASC' },
    });
    return rows.map(fromOrm);
  }

  async findActiveByPaymentIds(
    paymentIds: string[],
  ): Promise<PaymentAllocation[]> {
    if (paymentIds.length === 0) return [];
    const rows = await this.scopedFindMany(
      { paymentId: In(paymentIds), deletedAt: IsNull() },
      {
        select: PAYMENT_ALLOCATION_SELECT,
        order: { allocatedAt: 'ASC', id: 'ASC' },
      },
    );
    return rows.map(fromOrm);
  }

  async findActiveByReceivableIds(
    receivableIds: string[],
  ): Promise<Map<string, PaymentAllocation[]>> {
    const grouped = new Map<string, PaymentAllocation[]>();
    if (receivableIds.length === 0) return grouped;
    const rows = await this.scopedFindMany(
      { receivableId: In(receivableIds), deletedAt: IsNull() },
      {
        select: PAYMENT_ALLOCATION_SELECT,
        order: { allocatedAt: 'ASC', id: 'ASC' },
      },
    );
    for (const row of rows) {
      const bucket = grouped.get(row.receivableId) ?? [];
      bucket.push(fromOrm(row));
      grouped.set(row.receivableId, bucket);
    }
    return grouped;
  }

  async findByCustomerId(
    customerId: string,
    limit: number,
  ): Promise<PaymentAllocation[]> {
    const organizationId = this.tenantContext.getOrganizationId();
    const rows = await this.ormRepo
      .createQueryBuilder('allocation')
      .select([
        'allocation.id',
        'allocation.organizationId',
        'allocation.paymentId',
        'allocation.receivableId',
        'allocation.allocatedAmount',
        'allocation.allocatedAt',
        'allocation.allocatedByUserId',
        'allocation.deletedAt',
        'allocation.deletedByUserId',
        'allocation.undoReason',
        'allocation.createdAt',
      ])
      .innerJoin(
        'receivables',
        'receivable',
        // receivables.id is uuid while payment_allocations.receivableId is
        // varchar, so Postgres rejects `uuid = varchar` at plan time. Cast the
        // uuid side, matching the joins in
        // typeorm-receivable-balance-history-query.ts.
        'receivable.id::text = allocation."receivableId"',
      )
      .where('allocation."organizationId" = :organizationId', {
        organizationId,
      })
      .andWhere('receivable."customerId" = :customerId', { customerId })
      .andWhere('allocation."deletedAt" IS NULL')
      .orderBy('allocation."allocatedAt"', 'DESC')
      .take(limit)
      .getMany();
    return rows.map(fromOrm);
  }

  async findByCustomerIds(
    customerIds: string[],
    limitPerCustomer: number,
  ): Promise<Map<string, PaymentAllocation[]>> {
    const grouped = new Map<string, PaymentAllocation[]>();
    if (customerIds.length === 0) return grouped;

    const organizationId = this.tenantContext.getOrganizationId();
    // ROW_NUMBER() applies the per-customer limit in Postgres before any row
    // is hydrated — a customer with a long history no longer transfers every
    // allocation just to keep the newest `limitPerCustomer`. The tenant and
    // soft-delete predicates sit inside the inner query, before the partition.
    const rows: Array<PaymentAllocationOrmEntity & { customerId: string }> =
      await this.ormRepo.manager.query(
        `
          SELECT
            ranked.id AS "id",
            ranked."organizationId" AS "organizationId",
            ranked."paymentId" AS "paymentId",
            ranked."receivableId" AS "receivableId",
            ranked."allocatedAmount" AS "allocatedAmount",
            ranked."allocatedAt" AS "allocatedAt",
            ranked."allocatedByUserId" AS "allocatedByUserId",
            ranked."deletedAt" AS "deletedAt",
            ranked."deletedByUserId" AS "deletedByUserId",
            ranked."undoReason" AS "undoReason",
            ranked."createdAt" AS "createdAt",
            ranked."customerId" AS "customerId"
          FROM (
            SELECT
              a.*,
              r."customerId",
              ROW_NUMBER() OVER (
                PARTITION BY r."customerId"
                ORDER BY a."allocatedAt" DESC
              ) AS rn
            FROM payment_allocations a
            INNER JOIN receivables r ON r.id::text = a."receivableId"
            WHERE a."organizationId" = $1
              AND a."deletedAt" IS NULL
              AND r."customerId" = ANY($2)
          ) ranked
          WHERE ranked.rn <= $3
          ORDER BY ranked."customerId", ranked."allocatedAt" DESC
        `,
        [organizationId, customerIds, limitPerCustomer],
      );

    for (const row of rows) {
      const bucket = grouped.get(row.customerId) ?? [];
      bucket.push(fromOrm(row));
      grouped.set(row.customerId, bucket);
    }

    return grouped;
  }
}
