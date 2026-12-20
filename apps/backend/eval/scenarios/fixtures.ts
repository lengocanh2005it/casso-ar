import type { EvalTurn } from '../harness/scenario';

export const overdueItems = {
  items: [
    {
      receivableId: 'rec-1',
      customerId: 'customer-alpha',
      customerName: 'Công ty TNHH Dược phẩm Tâm An',
      invoiceNumber: 'HD-2026-0037',
      remainingAmount: 13_000_000,
      dueDate: '2026-11-01T00:00:00.000Z',
    },
    {
      receivableId: 'rec-2',
      customerId: 'customer-beta',
      customerName: 'Công ty CP Thiết bị Minh Long',
      invoiceNumber: 'HD-2026-0041',
      remainingAmount: 48_500_000,
      dueDate: '2026-10-15T00:00:00.000Z',
    },
  ],
  hasMore: false,
  nextCursor: null,
};

export const draftResult = {
  draftId: 'draft-1',
  receivableId: 'rec-1',
  recipientEmail: 'ap@taman.vn',
  subject: 'Nhắc thanh toán',
  bodyHtml: '<p>Nội dung</p>',
};

export const overdueRow =
  '1. **Công ty TNHH Dược phẩm Tâm An** - Số hóa đơn **HD-2026-0037** - Số tiền còn lại **13000000 VNĐ** - Hạn thanh toán **01/11/2026**';

export const askCustomer: EvalTurn = {
  content: 'Bạn cho biết tên khách hàng hoặc số hóa đơn cần nhắc thanh toán?',
};

export const noPermission: EvalTurn = {
  content:
    'Bạn không có quyền thực hiện thao tác này. Vui lòng liên hệ quản trị viên tổ chức.',
};

export function variant(id: string, turns: EvalTurn[], weight = 1) {
  return { id, turns, weight };
}
