import type { EntityManager } from 'typeorm';
import type { ICustomerRepository } from '../../customers/application/customer-repository.port';
import type { IInvoiceRepository } from '../../invoices/application/invoice-repository.port';
import type { IReceivableRepository } from '../../receivables/application/receivable-repository.port';
import type { ReminderConfirmationSnapshot } from './draft-repository.port';

export type { ReminderConfirmationSnapshot } from './draft-repository.port';

export const PENDING_ACTION_EXPIRY_MINUTES = 10;

export type CopilotPendingActionStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface SendReminderEmailPayload {
  draftId: string;
  receivableId: string;
  flowId?: string | null;
  customerName?: string | null;
  invoiceNumber?: string | null;
  // Display facts for the confirmation screen (#548); snapshot stays the
  // authority for confirm-time revalidation.
  remainingAmount?: number;
  dueDate?: string;
  snapshot?: ReminderConfirmationSnapshot | null;
}

export async function enrichSendReminderEmailPayload(
  payload: SendReminderEmailPayload,
  organizationId: string,
  receivableRepo: IReceivableRepository | undefined,
  customerRepo: ICustomerRepository | undefined,
  invoiceRepo: IInvoiceRepository | undefined,
): Promise<SendReminderEmailPayload> {
  if (!receivableRepo || !customerRepo || !invoiceRepo) {
    return payload;
  }

  const receivable = await receivableRepo.findById(payload.receivableId);
  if (!receivable || receivable.organizationId !== organizationId) {
    return payload;
  }

  const [customer, invoice] = await Promise.all([
    customerRepo.findById(receivable.customerId),
    receivable.invoiceId
      ? invoiceRepo.findById(receivable.invoiceId)
      : Promise.resolve(null),
  ]);

  const customerName =
    customer?.organizationId === organizationId ? customer.name : null;
  const invoiceNumber =
    invoice?.organizationId === organizationId ? invoice.invoiceNumber : null;
  return {
    ...payload,
    ...(customerName ? { customerName } : {}),
    ...(invoiceNumber ? { invoiceNumber } : {}),
    remainingAmount: receivable.remainingAmount,
    dueDate: receivable.dueDate.toISOString(),
  };
}

export interface CopilotPendingAction {
  id: string;
  organizationId: string;
  conversationId: string;
  actionType: 'SEND_REMINDER_EMAIL';
  payload: SendReminderEmailPayload;
  status: CopilotPendingActionStatus;
  createdAt: Date;
  resolvedAt: Date | null;
  resolvedByUserId: string | null;
}

export interface ICopilotPendingActionRepository {
  create(
    conversationId: string,
    payload: SendReminderEmailPayload,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction>;
  findById(id: string): Promise<CopilotPendingAction | null>;
  markExpired(id: string): Promise<void>;
  confirmIfPending(
    id: string,
    resolvedByUserId: string,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction | null>;
  cancelIfPending(
    id: string,
    resolvedByUserId: string,
    manager?: EntityManager,
  ): Promise<CopilotPendingAction | null>;
  findLatestForDraftIds(
    draftIds: string[],
    manager?: EntityManager,
  ): Promise<Map<string, CopilotPendingAction>>;
  findCurrentPending(
    conversationId: string,
  ): Promise<CopilotPendingAction | null>;
  findCurrentPendings(conversationId: string): Promise<CopilotPendingAction[]>;
  findByIds(ids: string[]): Promise<CopilotPendingAction[]>;
  findLatestResolved(
    conversationId: string,
  ): Promise<CopilotPendingAction | null>;
}

export const COPILOT_PENDING_ACTION_REPOSITORY = Symbol(
  'COPILOT_PENDING_ACTION_REPOSITORY',
);
