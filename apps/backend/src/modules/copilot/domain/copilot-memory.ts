/** Điều người dùng nhờ Copilot ghi nhớ để dùng lại ở các cuộc trò chuyện sau (#583). */
export interface CopilotMemory {
  id: string;
  organizationId: string;
  userId: string;
  /** null = áp dụng chung, không gắn với khách hàng nào. */
  customerId: string | null;
  content: string;
  createdAt: Date;
  expiresAt: Date;
}

export const MAX_COPILOT_MEMORIES = 30;
export const MAX_COPILOT_MEMORY_LENGTH = 200;
export const COPILOT_MEMORY_TTL_DAYS = 180;
const MIN_QUOTE_LENGTH = 10;

/**
 * Lớp chặn thứ hai sau chỉ dẫn cho mô hình: chỉ nhận ra các mẫu rõ ràng.
 * Thứ tự quan trọng — loại cụ thể đứng trước "số tiền" để báo đúng lý do.
 */
const FORBIDDEN_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  unless?: RegExp;
  label: string;
}> = [
  {
    pattern: /mật khẩu|password|passcode|(?<!\p{L})(?:otp|mã pin)(?!\p{L})/iu,
    label: 'mật khẩu hoặc mã xác thực',
  },
  { pattern: /[^\s@]+@[^\s@]+\.[^\s@]+/u, label: 'địa chỉ email' },
  {
    pattern:
      /(?:số tài khoản|(?<!\p{L})(?:stk|tài khoản|tk)(?!\p{L}))[^\d]{0,40}\d[\d .-]{4,}/iu,
    label: 'số tài khoản',
  },
  {
    pattern: /(?<![\p{L}\d])(?:\+?84|0)(?:[ .-]?\d){9,10}(?!\d)/u,
    label: 'số điện thoại',
  },
  {
    pattern:
      /(?<!\d)(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})(?!\d)|(?:đến hạn|hạn thanh toán|hạn trả|hạn nợ).{0,40}?(?<!\d)\d{1,2}[/-]\d{1,2}(?!\d)/iu,
    label: 'ngày đến hạn',
  },
  {
    pattern:
      /\d[\d.,]*\s*(?:k|tr|triệu|nghìn|ngàn|tỷ|tỉ|đ|₫|đồng|vnđ|vnd)(?!\p{L})|(?<!\d)\d{1,3}(?:[., ]\d{3})+(?!\d)|(?<![\p{L}\d-])\d{6,}(?!\d)|(?<!\p{L})(?:số dư|dư nợ)(?!\p{L})/iu,
    label: 'số tiền hoặc số dư',
  },
  {
    pattern:
      /(?:đang|còn|vẫn|chưa)\s+(?:nợ|quá hạn|thanh toán|trả(?! lời))|(?:đã|vừa)\s+(?:thanh toán|trả(?! lời)|tất toán)/iu,
    // Quy tắc làm việc ("Khi khách còn nợ…") không phải là trạng thái nợ của ai.
    unless: /(?<!\p{L})(?:khi|nếu|nào|những|các|mỗi|với)(?!\p{L})/iu,
    label: 'trạng thái nợ',
  },
];

/** Bỏ ký tự ẩn, đưa về NFC và một dòng để so sánh, kiểm mẫu và đưa vào prompt. */
function normalize(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
}

function toKey(text: string): string {
  return normalize(text).toLowerCase();
}

export function createCopilotMemory(input: {
  organizationId: string;
  userId: string;
  customerId: string | null;
  content: string;
  now: Date;
}): Omit<CopilotMemory, 'id'> {
  const content = normalize(input.content);
  if (!content) throw new Error('Nội dung ghi nhớ không được để trống');
  if (content.length > MAX_COPILOT_MEMORY_LENGTH) {
    throw new Error(
      `Nội dung ghi nhớ tối đa ${MAX_COPILOT_MEMORY_LENGTH} ký tự`,
    );
  }
  const forbidden = FORBIDDEN_PATTERNS.find(
    ({ pattern, unless }) => pattern.test(content) && !unless?.test(content),
  );
  if (forbidden) {
    throw new Error(
      `Copilot không ghi nhớ ${forbidden.label}. Chỉ ghi nhớ sở thích, cách gọi tên và cách làm việc.`,
    );
  }
  return {
    organizationId: input.organizationId,
    userId: input.userId,
    customerId: input.customerId,
    content,
    createdAt: input.now,
    expiresAt: copilotMemoryExpiry(input.now),
  };
}

export function copilotMemoryExpiry(now: Date): Date {
  return new Date(now.getTime() + COPILOT_MEMORY_TTL_DAYS * 86_400_000);
}

type MemoryIdentity = Pick<CopilotMemory, 'customerId' | 'content'>;

export function isSameMemory(a: MemoryIdentity, b: MemoryIdentity): boolean {
  return a.customerId === b.customerId && toKey(a.content) === toKey(b.content);
}

export function isQuotedFromMessage(quote: string, message: string): boolean {
  const key = toKey(quote);
  return key.length >= MIN_QUOTE_LENGTH && toKey(message).includes(key);
}
