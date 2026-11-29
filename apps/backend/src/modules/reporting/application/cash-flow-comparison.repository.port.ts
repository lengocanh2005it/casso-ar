export const CASH_FLOW_COMPARISON_REPOSITORY = Symbol(
  'CASH_FLOW_COMPARISON_REPOSITORY'
);

export interface ReceiptPeriod {
  from: Date;
  toExclusive: Date;
}

export interface ReceiptComparisonPeriods {
  current: ReceiptPeriod;
  previous: ReceiptPeriod;
}

export interface ReceiptAmounts {
  previousAmount: string;
  currentAmount: string;
}

export interface ReceiptComparisonRow extends ReceiptAmounts {
  kind:
    | 'total'
    | 'increase'
    | 'decrease'
    | 'other_increases'
    | 'other_decreases'
    | 'unknown';
  customerId: string | null;
  customerName: string | null;
}

export interface ICashFlowComparisonRepository {
  compare(
    organizationId: string,
    periods: ReceiptComparisonPeriods
  ): Promise<ReceiptComparisonRow[]>;
}
