import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import type { EntityManager } from 'typeorm';

export interface CopilotDraft {
  id: string;
  organizationId: string;
  userId: string | null;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
  createdAt: Date;
  snapshot?: ReminderConfirmationSnapshot | null;
}
export interface ReminderConfirmationSnapshot extends Record<string, unknown> {
  organizationId: string;
  receivableId: string;
  customerEmail: string;
  invoiceNumber: string | null;
  dueDate: string;
  receivableStatus: string;
  remainingAmount: number;
  hasOpenDispute: boolean;
}

export interface ICopilotDraftRepository {
  save(draft: CopilotDraft, manager?: EntityManager): Promise<void>;
  findById(id: string): Promise<CopilotDraft | null>;
  findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<CopilotDraft | null>;
  findAllForUser(userId: string): Promise<CopilotDraft[]>;
  delete(id: string, manager?: EntityManager): Promise<void>;
}

export const COPILOT_DRAFT_REPOSITORY = Symbol('COPILOT_DRAFT_REPOSITORY');
