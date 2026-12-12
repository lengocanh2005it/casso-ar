import { ReceivableStatus } from '@casso-ar/shared-types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  CHANGE_SOURCE_OPTIONS,
  ReceivableBalanceHistoryFilters,
  type ReceivableBalanceHistoryFilterValues,
} from './receivable-balance-history-filters';

const values: ReceivableBalanceHistoryFilterValues = {
  from: '',
  to: '',
  receivableId: '',
  search: '',
  status: ReceivableStatus.OPEN,
  changeSource: '',
};

describe('ReceivableBalanceHistoryFilters', () => {
  it('searches by invoice number or customer name instead of a technical id', () => {
    const onChange = vi.fn();
    render(
      <ReceivableBalanceHistoryFilters values={values} onChange={onChange} />,
    );

    // Filtering by the internal receivable UUID is not actionable for
    // business users (the id is shown nowhere in the UI); deep links with
    // ?receivableId= still work through the page's URL plumbing.
    expect(screen.queryByLabelText('Khoản phải thu')).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText(/mã kỹ thuật/),
    ).not.toBeInTheDocument();
    const search = screen.getByLabelText('Số hóa đơn hoặc khách hàng');
    expect(search).toHaveAttribute(
      'placeholder',
      'Tìm số hóa đơn hoặc tên khách hàng…',
    );
    fireEvent.change(search, { target: { value: 'INV-1' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ search: 'INV-1' }),
    );
    expect(CHANGE_SOURCE_OPTIONS).toContainEqual({
      value: 'ROLLOUT_BASELINE',
      label: 'Dữ liệu khởi tạo',
    });
  });
});
