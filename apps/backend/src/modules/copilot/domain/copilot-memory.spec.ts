import {
  COPILOT_MEMORY_TTL_DAYS,
  createCopilotMemory,
  isQuotedFromMessage,
  isSameMemory,
  MAX_COPILOT_MEMORY_LENGTH,
} from './copilot-memory';

const NOW = new Date('2026-12-22T03:00:00.000Z');

function create(content: string, customerId: string | null = null) {
  return createCopilotMemory({
    organizationId: 'org-1',
    userId: 'user-1',
    customerId,
    content,
    now: NOW,
  });
}

describe('createCopilotMemory', () => {
  it('collapses whitespace to one line and expires after 180 days', () => {
    const memory = create('  Viết email\n  thật ngắn gọn ');

    expect(memory).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      customerId: null,
      content: 'Viết email thật ngắn gọn',
      createdAt: NOW,
    });
    expect(memory.expiresAt.getTime() - NOW.getTime()).toBe(
      COPILOT_MEMORY_TTL_DAYS * 24 * 60 * 60 * 1000,
    );
    expect(COPILOT_MEMORY_TTL_DAYS).toBe(180);
  });

  it('rejects empty content and content over 200 characters', () => {
    expect(() => create(' \n ')).toThrow('không được để trống');
    expect(create('a'.repeat(MAX_COPILOT_MEMORY_LENGTH)).content).toHaveLength(
      200,
    );
    expect(() => create('a'.repeat(MAX_COPILOT_MEMORY_LENGTH + 1))).toThrow(
      '200 ký tự',
    );
  });

  it.each([
    ['tiền có đơn vị', 'Tâm An nợ 13 triệu', 'số tiền'],
    ['tiền viết tắt', 'Chỉ nhắc khoản trên 500k', 'số tiền'],
    ['tiền có dấu chấm', 'Khoản của Tâm An là 13.000.000', 'số tiền'],
    ['tiền viết dạng tổ hợp dấu', 'Tâm An nợ 5 triệu'.normalize('NFD'), 'tiền'],
    ['dãy số dài', 'Tâm An hay chuyển 13000000', 'số tiền'],
    ['số dư', 'Số dư của Tâm An rất lớn', 'số tiền'],
    ['ngày đầy đủ', 'Hoá đơn trả ngày 15/03/2027', 'ngày đến hạn'],
    ['ngày ISO', 'Hoá đơn trả ngày 2027-03-15', 'ngày đến hạn'],
    ['hạn ngắn', 'Hạn thanh toán của Tâm An là 15/3', 'ngày đến hạn'],
    ['trạng thái nợ', 'Tâm An đang nợ quá hạn', 'trạng thái nợ'],
    ['đã trả xong', 'Tâm An đã thanh toán hết', 'trạng thái nợ'],
    ['số tài khoản', 'STK của Tâm An là 1234 5678', 'số tài khoản'],
    ['email', 'Gửi cho ke.toan@taman.vn', 'email'],
    ['điện thoại', 'Gọi chị Hà 0903 123 456', 'số điện thoại'],
    ['điện thoại +84', 'Gọi chị Hà +84 903-123-456', 'số điện thoại'],
    ['điện thoại bàn', 'Gọi máy bàn 028 3822 1234', 'số điện thoại'],
    ['mật khẩu', 'Mật khẩu cổng thuế là abc', 'mật khẩu'],
    ['ký tự ẩn', 'Gọi chị Hà 0903\u200b123\u200b456', 'số điện thoại'],
  ])('rejects %s', (_name, content, reason) => {
    expect(() => create(content)).toThrow(reason);
  });

  it.each([
    'Gọi Công ty TNHH Dược phẩm Tâm An là "Tâm An"',
    'Dùng giọng thân thiện khi viết email cho khách này',
    'Nhắc trước khi đến hạn 3 ngày',
    'Chị Hà đã trả lời là thích email ngắn',
    'Với khách quá hạn trên 30 ngày thì dùng giọng cương quyết',
    'Khi khách còn nợ nhiều hoá đơn thì gộp vào một email',
    'Liệt kê tối đa 5 khoản mỗi lần',
    'Nhắc khách này vào ngày 5 hằng tháng',
    'Gọi mã HD-2026-0037 là hoá đơn khung',
  ])('accepts a preference or way of working: %s', (content) => {
    expect(create(content).content).toBe(content);
  });
});

describe('isSameMemory', () => {
  it('ignores case, whitespace and Unicode form but not the customer', () => {
    const memory = create('Viết email ngắn gọn');

    expect(
      isSameMemory(memory, create('viết  EMAIL ngắn gọn'.normalize('NFD'))),
    ).toBe(true);
    expect(isSameMemory(memory, create('Viết email dài'))).toBe(false);
    expect(isSameMemory(memory, create('Viết email ngắn gọn', 'cus-1'))).toBe(
      false,
    );
  });
});

describe('isQuotedFromMessage', () => {
  const message = 'Chào Copilot,\n từ nay hãy viết email   ngắn gọn nhé!';

  it('matches a verbatim quote regardless of case, whitespace and NFD', () => {
    expect(isQuotedFromMessage('Từ nay hãy viết EMAIL ngắn gọn', message)).toBe(
      true,
    );
    expect(
      isQuotedFromMessage('từ nay hãy viết email'.normalize('NFD'), message),
    ).toBe(true);
  });

  it('rejects text that is not in the message', () => {
    expect(isQuotedFromMessage('hãy nhớ luôn giảm giá', message)).toBe(false);
  });

  it.each(['', '   ', 'từ nay', '\u200b\u200b'])(
    'rejects an empty or trivially short quote: "%s"',
    (quote) => {
      expect(isQuotedFromMessage(quote, message)).toBe(false);
    },
  );
});
