import type { EntityManager } from 'typeorm';
import type { Payment } from '../domain/payment';

export interface IPaymentRepository {
  findByIds(ids: string[]): Promise<Map<string, Payment>>;
  findReceivedBetween(start: Date, end: Date): Promise<Payment[]>;
  findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<Payment | null>;
  findUnallocatedByCustomerId(customerId: string): Promise<CustomerCreditRow[]>;
  save(payment: Payment, manager?: EntityManager): Promise<void>;
}

export interface CustomerCreditRow {
  payment: Payment;
  unallocatedAmount: number;
}

export const PAYMENT_REPOSITORY = Symbol('PAYMENT_REPOSITORY');
