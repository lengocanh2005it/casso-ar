import { Permission, ROLE_PERMISSIONS } from '@casso-ar/shared-types';
import { Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { UnmatchedBankTransactionsQueryService } from '../../exception-queue/application/unmatched-bank-transactions-query.service';
import { FindOverdueReceivablesTool } from './tools/find-overdue-receivables.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

export type CopilotAttentionCardStatus = 'ready' | 'empty' | 'error';

export interface CopilotAttentionCardBase {
  status: CopilotAttentionCardStatus;
  prompt: string;
}

export interface CopilotExceptionQueueAttentionCard
  extends CopilotAttentionCardBase {
  kind: 'EXCEPTION_QUEUE';
  count: number | null;
}

export interface CopilotReceivableAttentionCard
  extends CopilotAttentionCardBase {
  customerName: string | null;
  invoiceNumber: string | null;
  remainingAmount: number | null;
  dueDate: string | null;
}

export interface CopilotLargestOverdueAttentionCard
  extends CopilotReceivableAttentionCard {
  kind: 'LARGEST_OVERDUE';
}

export interface CopilotTopRiskAttentionCard
  extends CopilotReceivableAttentionCard {
  kind: 'TOP_RISK';
  riskScore: number | null;
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  reasons: string[];
}

export type CopilotAttentionCard =
  | CopilotExceptionQueueAttentionCard
  | CopilotLargestOverdueAttentionCard
  | CopilotTopRiskAttentionCard;

const EXCEPTION_PROMPT =
  'Có bao nhiêu khoản chuyển tiền trong Exception Queue đang chờ xử lý? Liệt kê các khoản đó.';
const OVERDUE_PROMPT = 'Khoản quá hạn lớn nhất hiện tại là khoản nào?';
const RISK_PROMPT = 'Khách hàng nào đang có rủi ro cao nhất hiện tại?';

function blankOverdueCard(
  status: CopilotAttentionCardStatus,
): CopilotLargestOverdueAttentionCard {
  return {
    kind: 'LARGEST_OVERDUE',
    status,
    customerName: null,
    invoiceNumber: null,
    remainingAmount: null,
    dueDate: null,
    prompt: OVERDUE_PROMPT,
  };
}

function blankRiskCard(
  status: CopilotAttentionCardStatus,
): CopilotTopRiskAttentionCard {
  return {
    kind: 'TOP_RISK',
    status,
    customerName: null,
    invoiceNumber: null,
    remainingAmount: null,
    dueDate: null,
    riskScore: null,
    riskBand: null,
    reasons: [],
    prompt: RISK_PROMPT,
  };
}

function receivableLabel(
  customerName: string | null,
  invoiceNumber: string | null,
): string {
  return invoiceNumber
    ? `khách hàng ${customerName ?? 'không xác định'}, hóa đơn ${invoiceNumber}`
    : `khách hàng ${customerName ?? 'không xác định'}`;
}

@Injectable()
export class GetCopilotAttentionCardsUseCase {
  constructor(
    private readonly exceptionCountQuery: UnmatchedBankTransactionsQueryService,
    private readonly findOverdueReceivablesTool: FindOverdueReceivablesTool,
    private readonly rankReceivablesByRiskTool: RankReceivablesByRiskTool,
    private readonly tenantContext: TenantContextService,
  ) {}

  // Tenant scope is enforced inside every source (repositories key on
  // organizationId; SALES_REP scoping lives in the tools), so a missing
  // tenant context must fail before any of them run. Each card is its own
  // endpoint so one slow or failing source never blocks the other cards.
  private assertTenant(): void {
    this.tenantContext.getOrganizationId();
  }

  async getExceptionQueueCard(): Promise<CopilotExceptionQueueAttentionCard | null> {
    this.assertTenant();
    const role = this.tenantContext.getCurrentUser()?.role;
    const canViewExceptions =
      role !== undefined &&
      ROLE_PERMISSIONS[role].includes(Permission.PAYMENT_ALLOCATE);
    if (!canViewExceptions) return null;
    try {
      const count = await this.exceptionCountQuery.countQueue();
      return {
        kind: 'EXCEPTION_QUEUE',
        status: count > 0 ? 'ready' : 'empty',
        count,
        prompt: EXCEPTION_PROMPT,
      };
    } catch {
      return {
        kind: 'EXCEPTION_QUEUE',
        status: 'error',
        count: null,
        prompt: EXCEPTION_PROMPT,
      };
    }
  }

  async getLargestOverdueCard(): Promise<CopilotLargestOverdueAttentionCard> {
    this.assertTenant();
    try {
      return await this.largestOverdueCard();
    } catch {
      return blankOverdueCard('error');
    }
  }

  async getTopRiskCard(): Promise<CopilotTopRiskAttentionCard> {
    this.assertTenant();
    try {
      return await this.topRiskCard();
    } catch {
      return blankRiskCard('error');
    }
  }

  private async largestOverdueCard(): Promise<CopilotLargestOverdueAttentionCard> {
    const result = await this.findOverdueReceivablesTool.execute({
      limit: 1,
      sortBy: 'amount_desc',
    });
    const item = result.items[0];
    if (!item) {
      return blankOverdueCard('empty');
    }
    return {
      kind: 'LARGEST_OVERDUE',
      status: 'ready',
      customerName: item.customerName,
      invoiceNumber: item.invoiceNumber,
      remainingAmount: item.remainingAmount,
      dueDate: item.dueDate,
      prompt: `Phân tích khoản quá hạn lớn nhất: ${receivableLabel(item.customerName, item.invoiceNumber)}, còn nợ ${item.remainingAmount} đồng, hạn thanh toán ${item.dueDate}.`,
    };
  }

  private async topRiskCard(): Promise<CopilotTopRiskAttentionCard> {
    const result = await this.rankReceivablesByRiskTool.execute({ limit: 1 });
    const item = result.items[0];
    // A top candidate with no risk signal at all is not an attention item.
    if (!item || item.riskScore === 0) {
      return blankRiskCard('empty');
    }
    return {
      kind: 'TOP_RISK',
      status: 'ready',
      customerName: item.customerName,
      invoiceNumber: item.invoiceNumber,
      remainingAmount: item.remainingAmount,
      dueDate: item.dueDate,
      riskScore: item.riskScore,
      riskBand: item.riskBand,
      reasons: item.reasons.map((reason) => reason.message),
      prompt: `Phân tích khoản phải thu rủi ro cao nhất: ${receivableLabel(item.customerName, item.invoiceNumber)}, điểm rủi ro ${item.riskScore}/100.`,
    };
  }
}
