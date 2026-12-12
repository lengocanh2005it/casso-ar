import type { ReceivableStatus } from '@casso-ar/shared-types';

export interface GuidedReminderPage<TItem> {
  items: TItem[];
  total: number;
  page: number;
  limit: number;
}

export interface GuidedReminderCustomer {
  id: string;
  name: string;
  email: string;
  eligibleReceivableCount: number;
}

export interface GuidedReminderReceivable {
  id: string;
  customerId: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: Date;
  status: ReceivableStatus;
  isDisputed: boolean;
}

export interface GuidedReminderCustomerQuery {
  organizationId: string;
  salesRepresentativeId?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface GuidedReminderReceivableQuery {
  organizationId: string;
  customerId: string;
  salesRepresentativeId?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface IGuidedReminderRepository {
  listCustomers(
    query: GuidedReminderCustomerQuery,
  ): Promise<GuidedReminderPage<GuidedReminderCustomer>>;
  listReceivables(
    query: GuidedReminderReceivableQuery,
  ): Promise<GuidedReminderPage<GuidedReminderReceivable>>;
}

export const GUIDED_REMINDER_REPOSITORY = Symbol('GUIDED_REMINDER_REPOSITORY');
