import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';

export { DraftLanguage, DraftTone };
// Draft fields that only carry the organization default, not a user's choice:
// the server ranks those below the user's own memory.
export type OrganizationDefaultField = 'tone' | 'language';

export interface CopilotDraftChoiceInput {
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
  organizationDefaultFields?: OrganizationDefaultField[];
}

export const DRAFT_CHOICE_DEFAULT_VALUE = '__default__';

export const DRAFT_TONE_OPTIONS: Array<{
  value: DraftTone | null;
  label: string;
}> = [
  { value: null, label: 'Mặc định' },
  { value: DraftTone.POLITE, label: 'Lịch sự' },
  { value: DraftTone.FIRM, label: 'Cương quyết' },
  { value: DraftTone.FRIENDLY, label: 'Thân thiện' },
];

export const DRAFT_LANGUAGE_OPTIONS: Array<{
  value: DraftLanguage | null;
  label: string;
}> = [
  { value: null, label: 'Mặc định' },
  { value: DraftLanguage.VI, label: 'Tiếng Việt' },
  { value: DraftLanguage.EN, label: 'Tiếng Anh' },
];

export interface CopilotMessageDraft {
  draftId: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export type CopilotEntityReferenceType =
  | 'RECEIVABLE'
  | 'CUSTOMER'
  | 'EXCEPTION_QUEUE';

export interface CopilotEntityReference {
  type: CopilotEntityReferenceType;
  id: string;
  label: string;
}

export interface CopilotMemoryChange {
  memoryId: string;
  outcome: 'CREATED' | 'RENEWED' | 'REPLACED';
  content: string;
  previousContent: string | null;
  customerName: string | null;
}

export interface CopilotMessage {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'GUIDED';
  guidedEvent?: GuidedEvent;
  content: string;
  createdAt: string;
  isPartial?: boolean;
  // Frontend-only: why this partial message ended. The server never sends this.
  partialReason?: 'stopped' | 'failed';
  drafts?: CopilotMessageDraft[];
  insightCards?: CopilotInsightCard[];
  suggestions?: string[];
  references?: CopilotEntityReference[];
  memoryChanges?: CopilotMemoryChange[];
}

export const COPILOT_INSIGHT_PROMPT_INTENTS = [
  'PAYMENT_HISTORY',
  'DRAFT_REMINDER',
  'CONTINUE',
  'EXPLAIN',
] as const;

export interface CopilotInsightPrompt {
  intent: (typeof COPILOT_INSIGHT_PROMPT_INTENTS)[number];
  label: string;
  prompt: string;
}
export interface CopilotOverdueInsightItem {
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  overdueDays: number;
  prompts: CopilotInsightPrompt[];
}
export interface CopilotRiskInsightItem {
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  prompts: CopilotInsightPrompt[];
  riskScore: number;
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW';
  reasons: string[];
}
export interface CopilotUnusualInsightItem {
  kind: 'SHORTFALL' | 'NEAR_DUPLICATE' | 'HISTORICAL_LATE';
  customerName: string | null;
  invoiceNumber: string | null;
  description: string;
  prompts: CopilotInsightPrompt[];
}
export interface CopilotInsightCardBase {
  title: string;
}
export interface CopilotOverdueInsightCard extends CopilotInsightCardBase {
  kind: 'OVERDUE';
  items: CopilotOverdueInsightItem[];
  continuationPrompt: CopilotInsightPrompt | null;
}
export interface CopilotRiskInsightCard extends CopilotInsightCardBase {
  kind: 'RISK';
  items: CopilotRiskInsightItem[];
}
export interface CopilotUnusualInsightCard extends CopilotInsightCardBase {
  kind: 'UNUSUAL_PAYMENT';
  items: CopilotUnusualInsightItem[];
  warnings: string[];
}
export type CopilotInsightCard =
  | CopilotOverdueInsightCard
  | CopilotRiskInsightCard
  | CopilotUnusualInsightCard;

export interface CopilotAttentionCard {
  kind: 'EXCEPTION_QUEUE' | 'LARGEST_OVERDUE' | 'TOP_RISK';
  status: 'ready' | 'empty' | 'error';
  prompt: string;
  count: number | null;
  customerName: string | null;
  invoiceNumber: string | null;
  remainingAmount: number | null;
  dueDate: string | null;
  riskScore: number | null;
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  reasons: string[];
}

export interface CopilotAttentionCardSource {
  kind: CopilotAttentionCard['kind'];
  status: 'loading' | 'ready' | 'empty' | 'error';
  card?: CopilotAttentionCard;
}

export interface CopilotPendingAction {
  id: string;
  actionType: 'SEND_REMINDER_EMAIL';
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  payload: {
    draftId: string;
    receivableId: string;
    customerName?: string | null;
    invoiceNumber?: string | null;
    remainingAmount?: number;
    dueDate?: string;
  };
  receivableLabel: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface BatchConfirmItemResult {
  actionId: string;
  status: 'CONFIRMED' | 'FAILED';
  reminderExecutionId: string | null;
  errorCode: string | null;
  message: string | null;
}

export interface BatchConfirmResult {
  results: BatchConfirmItemResult[];
  succeeded: number;
  failed: number;
}

export type CopilotDraftStatus =
  | 'DRAFTED'
  | 'PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface CopilotDraft {
  id: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
  status: CopilotDraftStatus;
  pendingActionId: string | null;
  createdAt: string;
}

export interface CopilotDraftRegeneration {
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export interface CopilotDraftsPage {
  items: CopilotDraft[];
  total: number;
}

export interface CopilotConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  lastMessageAt: string;
}

export interface CopilotConversationsPage {
  items: CopilotConversationSummary[];
  total: number;
}

export interface GuidedCustomer {
  id: string;
  name: string;
  email: string;
  eligibleReceivableCount: number;
}
export interface GuidedReceivable {
  id: string;
  customerId: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  status: string;
  isDisputed: boolean;
}
export interface GuidedPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
/** The server's view of a streaming turn (#582). */
export type CopilotTurnStatus =
  | 'RUNNING'
  | 'CRASHED'
  | 'FAILED'
  | 'EXPIRED'
  | 'COMPLETED'
  | 'STOPPED'
  | 'CANCELLED';

export interface CopilotTurnState {
  turnKey: string;
  status: CopilotTurnStatus;
  errorCode: string | null;
  canAutoResume: boolean;
}
export type GuidedStep =
  | 'STARTED'
  | 'CUSTOMER_SELECTED'
  | 'RECEIVABLE_SELECTED'
  | 'OPTIONS_SELECTED'
  | 'DRAFT_CREATED'
  | 'SEND_PROPOSED'
  | 'CANCELLED'
  | 'EXITED'
  | 'COMPLETED';
export interface GuidedEvent {
  step: GuidedStep;
  status?: string;
  customerName?: string;
  invoiceNumber?: string | null;
  remainingAmount?: number;
  dueDate?: string;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
  reason?: string;
}
export type GuidedEventData = GuidedEvent & {
  flowId?: string;
  customerId?: string;
  receivableId?: string;
};
