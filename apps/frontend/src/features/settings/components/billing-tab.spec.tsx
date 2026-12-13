import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingTab } from './billing-tab';

const { useAuth } = vi.hoisted(() => ({ useAuth: vi.fn() }));
const { mutate, useInitiatePlanUpgrade } = vi.hoisted(() => ({
  mutate: vi.fn(),
  useInitiatePlanUpgrade: vi.fn(),
}));
const { usePlanPaymentHistory } = vi.hoisted(() => ({
  usePlanPaymentHistory: vi.fn(),
}));
const { PaymentDialog } = vi.hoisted(() => ({
  PaymentDialog: vi.fn(() => null),
}));
const { usePlans } = vi.hoisted(() => ({ usePlans: vi.fn() }));

vi.mock('@/contexts/auth-context', () => ({ useAuth }));
vi.mock('../api/use-settings', () => ({
  useInitiatePlanUpgrade,
  usePlanPaymentHistory,
}));
vi.mock('./payment-dialog', () => ({ PaymentDialog }));
vi.mock('@/features/plans/hooks/use-plans', () => ({ usePlans }));

const planCatalog = [
  {
    planId: 'FREE',
    priceVnd: 0,
    receivableMonthlyLimit: 50,
    bankConnectionLimit: 1,
    copilotChatMonthlyLimit: 50,
  },
  {
    planId: 'STARTER',
    priceVnd: 299_000,
    receivableMonthlyLimit: 500,
    bankConnectionLimit: 2,
    copilotChatMonthlyLimit: 100,
  },
  {
    planId: 'BUSINESS',
    priceVnd: 999_000,
    receivableMonthlyLimit: 5000,
    bankConnectionLimit: 5,
    copilotChatMonthlyLimit: 1000,
  },
  {
    planId: 'ENTERPRISE',
    priceVnd: 2_999_000,
    receivableMonthlyLimit: 15000,
    bankConnectionLimit: 10,
    copilotChatMonthlyLimit: 10000,
  },
];

function renderBillingTab() {
  return render(<BillingTab />, { wrapper: MemoryRouter });
}

describe('BillingTab', () => {
  beforeEach(() => {
    usePlanPaymentHistory.mockClear();
    usePlanPaymentHistory.mockReturnValue({
      data: { items: [], total: 0, page: 1, limit: 20 },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
  });

  it('shows catalog prices and all plan limits with value details', () => {
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'STARTER' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    expect(
      screen.getByRole('heading', { level: 2, name: 'Thanh toán' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Quản lý gói dịch vụ, giới hạn sử dụng và nâng cấp.'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Giá gói')).toHaveLength(4);
    // The FREE card title already reads "Miễn phí"; its price line shows
    // the 0 ₫ amount instead of repeating the word.
    expect(screen.getAllByText('Miễn phí')).toHaveLength(1);
    expect(screen.getByText(/^0\s₫$/)).toBeInTheDocument();
    expect(screen.getByText(/299\.000/)).toBeInTheDocument();
    expect(screen.getByText(/^999\.000/)).toBeInTheDocument();
    expect(screen.getByText(/2\.999\.000/)).toBeInTheDocument();
    const metricLines = screen
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(metricLines).toContain('50 khoản phải thu/tháng');
    expect(metricLines).toContain('500 khoản phải thu/tháng');
    expect(metricLines).toContain('5.000 khoản phải thu/tháng');
    expect(metricLines).toContain('15.000 khoản phải thu/tháng');
    expect(metricLines).toContain('1 kết nối ngân hàng');
    expect(metricLines).toContain('2 kết nối ngân hàng');
    expect(metricLines).toContain('5 kết nối ngân hàng');
    expect(metricLines).toContain('10 kết nối ngân hàng');
    expect(screen.getByText('100').closest('li')).toHaveTextContent(
      '100 lượt hỏi đáp AI/tháng',
    );
    expect(screen.getByText('Nhắc nợ tự động qua email')).toBeInTheDocument();
    expect(
      screen.queryByText('Không giới hạn số kết nối ngân hàng'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Hỗ trợ ưu tiên')).toBeInTheDocument();
  });

  it('nests each plan feature list one heading level under its section', () => {
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
    });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    // h2 section, then h3: an h4 here skips a level for screen readers.
    expect(
      screen.getAllByRole('heading', { level: 3, name: 'Điểm nổi bật' }).length,
    ).toBeGreaterThan(0);
  });

  it('announces loading and provides a retry action when the catalog fails', () => {
    const refetch = vi.fn();
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({
      isLoading: true,
      isError: false,
      refetch,
    });

    const { rerender } = renderBillingTab();
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải các gói');

    usePlans.mockReturnValue({ isLoading: false, isError: true, refetch });
    rerender(<BillingTab />);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(refetch).toHaveBeenCalledOnce();
  });

  it('keeps plan cards and upgrade actions usable when the catalog fails cold', () => {
    const refetch = vi.fn();
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    });

    renderBillingTab();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể tải thông tin gói',
    );
    expect(screen.getByText('Khởi đầu')).toBeInTheDocument();
    expect(screen.getByText('Chuyên nghiệp')).toBeInTheDocument();
    expect(screen.getByText('Doanh nghiệp')).toBeInTheDocument();
    expect(screen.getAllByText('Giá gói')).toHaveLength(4);
    expect(
      screen
        .getAllByText('khoản phải thu/tháng')
        .map((node) => node.closest('li')?.textContent),
    ).toEqual(Array(4).fill('— khoản phải thu/tháng'));
    expect(
      screen
        .getAllByText('kết nối ngân hàng')
        .map((node) => node.closest('li')?.textContent),
    ).toEqual(Array(4).fill('— kết nối ngân hàng'));

    const [firstUpgradeButton] = screen.getAllByRole('button', {
      name: 'Nâng cấp',
    });
    expect(screen.getAllByRole('button', { name: 'Nâng cấp' })).toHaveLength(3);
    fireEvent.click(firstUpgradeButton);

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        targetPlanId: 'STARTER',
        returnUrl: `${window.location.origin}/settings?tab=billing`,
        cancelUrl: `${window.location.origin}/settings?tab=billing`,
      }),
      expect.anything(),
    );
  });

  it('shows an upgrade button only on plans above the current plan, for a user with SUBSCRIPTION_MANAGE', () => {
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'STARTER' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    expect(screen.getByText('Khởi đầu')).toBeInTheDocument();
    expect(screen.getByText('Chuyên nghiệp')).toBeInTheDocument();
    const upgradeButtons = screen.getAllByRole('button', { name: 'Nâng cấp' });
    expect(upgradeButtons).toHaveLength(2); // BUSINESS, ENTERPRISE (not FREE, not current STARTER)
  });

  it('keeps cached catalog figures and flags them as stale when a refresh fails', () => {
    const refetch = vi.fn();
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({
      data: planCatalog,
      isLoading: false,
      isError: true,
      refetch,
    });

    renderBillingTab();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Chưa cập nhật được giá và giới hạn',
    );
    expect(screen.getByText(/299\.000/)).toBeInTheDocument();
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toContain('500 khoản phải thu/tháng');

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(refetch).toHaveBeenCalledOnce();
  });

  it('hides every upgrade button when the user lacks SUBSCRIPTION_MANAGE', () => {
    useAuth.mockReturnValue({
      user: { role: 'VIEWER', subscriptionPlan: 'FREE' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    expect(
      screen.queryByRole('button', { name: 'Nâng cấp' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Lịch sử thanh toán gói'),
    ).not.toBeInTheDocument();
    expect(usePlanPaymentHistory).not.toHaveBeenCalled();
  });

  it('shows payment history below plan cards for users with SUBSCRIPTION_MANAGE', () => {
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'STARTER' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    const lastPlanFeature = screen.getByText('Hỗ trợ ưu tiên');
    const historyTitle = screen.getByText('Lịch sử thanh toán gói');
    expect(
      lastPlanFeature.compareDocumentPosition(historyTitle) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(usePlanPaymentHistory).toHaveBeenCalledWith({ page: 1, limit: 20 });
  });

  it('initiates a checkout order for the clicked plan', () => {
    useAuth.mockReturnValue({
      user: { role: 'OWNER', subscriptionPlan: 'FREE' },
      refreshUser: vi.fn(),
    });
    useInitiatePlanUpgrade.mockReturnValue({ mutate, isPending: false });
    usePlans.mockReturnValue({ data: planCatalog, isLoading: false });

    renderBillingTab();

    const [firstUpgradeButton] = screen.getAllByRole('button', {
      name: 'Nâng cấp',
    });
    fireEvent.click(firstUpgradeButton);

    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({ targetPlanId: 'STARTER' }),
      expect.anything(),
    );
  });
});
