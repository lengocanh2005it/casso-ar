import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, FindOptionsSelect, Repository } from 'typeorm';
import { Between, In, Raw } from 'typeorm';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type {
  CustomerCreditRow,
  IPaymentRepository,
} from '../application/payment-repository.port';
import { Payment } from '../domain/payment';
import { PaymentOrmEntity } from './payment.orm-entity';

const PAYMENT_SELECT = {
  id: true,
  organizationId: true,
  customerId: true,
  bankTransactionId: true,
  totalAmount: true,
  allocatedAmount: true,
  payerName: true,
  receivedAt: true,
  createdAt: true,
} satisfies FindOptionsSelect<PaymentOrmEntity>;

// Explicit domain → ORM translation: the compiler checks every field, so a
// drift between the two shapes fails here instead of being cast away.
function toOrm(payment: Payment): PaymentOrmEntity {
  return {
    id: payment.id,
    organizationId: payment.organizationId,
    customerId: payment.customerId,
    bankTransactionId: payment.bankTransactionId,
    totalAmount: payment.totalAmount,
    allocatedAmount: payment.allocatedAmount,
    payerName: payment.payerName,
    receivedAt: payment.receivedAt,
    createdAt: payment.createdAt,
  };
}

// The `pg` driver returns `bigint` columns as strings (to avoid silent
// precision loss above Number.MAX_SAFE_INTEGER), so bigint money columns
// must be coerced back to number before reaching the domain layer.
function fromOrm(row: PaymentOrmEntity): Payment {
  return new Payment({
    ...row,
    totalAmount: Number(row.totalAmount),
    allocatedAmount: Number(row.allocatedAmount),
  });
}

@Injectable()
export class TypeOrmPaymentRepository
  extends BaseRepository<PaymentOrmEntity>
  implements IPaymentRepository
{
  constructor(
    @InjectRepository(PaymentOrmEntity)
    repo: Repository<PaymentOrmEntity>,
    tenantContext: TenantContextService,
  ) {
    super(repo, tenantContext);
  }

  async findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<Payment | null> {
    const organizationId = this.tenantContext.getOrganizationId();
    const row = await manager.findOne(PaymentOrmEntity, {
      where: { id, organizationId },
      lock: { mode: 'pessimistic_write' },
    });
    return row ? fromOrm(row) : null;
  }

  async findByIds(ids: string[]): Promise<Map<string, Payment>> {
    if (ids.length === 0) return new Map();

    const rows = await this.scopedFindMany(
      { id: In(ids) },
      { select: PAYMENT_SELECT },
    );
    return new Map(rows.map((row) => [row.id, fromOrm(row)]));
  }

  async findReceivedBetween(start: Date, end: Date): Promise<Payment[]> {
    const rows = await this.scopedFindMany(
      { receivedAt: Between(start, end) },
      { select: PAYMENT_SELECT, order: { receivedAt: 'DESC', id: 'DESC' } },
    );
    return rows.map(fromOrm);
  }

  async findUnallocatedByCustomerId(
    customerId: string,
  ): Promise<CustomerCreditRow[]> {
    const rows = await this.scopedFindMany(
      {
        customerId,
        totalAmount: Raw((alias) => `${alias} > "allocatedAmount"`),
      },
      { order: { receivedAt: 'ASC', id: 'ASC' } },
    );

    return rows.map((row) => {
      const payment = fromOrm(row);
      return { payment, unallocatedAmount: payment.unallocatedAmount };
    });
  }

  async save(payment: Payment, manager?: EntityManager): Promise<void> {
    await this.scopedSaveWithManager(toOrm(payment), manager);
  }
}
