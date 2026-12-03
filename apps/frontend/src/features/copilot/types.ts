export interface CopilotMessageDraft {
  draftId: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
}

export interface CopilotMessage {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  createdAt: string;
  isPartial?: boolean;
  drafts?: CopilotMessageDraft[];
  insightCards?: CopilotInsightCard[];
}

export interface CopilotInsightPrompt {
  intent: 'PAYMENT_HISTORY' | 'DRAFT_REMINDER' | 'CONTINUE';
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

export interface CopilotPendingAction {
  id: string;
  actionType: 'SEND_REMINDER_EMAIL';
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  payload: { draftId: string; receivableId: string };
  receivableLabel: string | null;
  createdAt: string;
  resolvedAt: string | null;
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
  status: CopilotDraftStatus;
  pendingActionId: string | null;
  createdAt: string;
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
