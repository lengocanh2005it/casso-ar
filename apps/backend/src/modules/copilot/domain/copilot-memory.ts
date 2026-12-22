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

const DEBT_STATE =
  /(?:đang|còn|vẫn|chưa)\s+(?:nợ|quá hạn|thanh toán|trả(?! lời))|(?:đã|vừa)\s+(?:thanh toán|trả(?! lời)|tất toán)/iu;
/**
 * Phần ngay trước cụm nợ phải là điều kiện hoặc nhóm khách nói chung ("Khi
 * khách…", "Với những khách…"). Khách có tên hay cách viết lạ đều bị từ chối.
 */
const GENERAL_RULE_BEFORE = new RegExp(
  [
    String.raw`(?:(?<!\p{L})(?:khi|nếu|với)\s+(?:(?:các|những|mỗi|mọi)\s+)?khách(?:\s+hàng)?`,
    String.raw`(?<!\p{L})(?:khi|nếu)\s+(?:hoá đơn|hóa đơn|khoản phải thu)`,
    String.raw`^\s*(?:khi|nếu)`,
    String.raw`^\s*(?:những|các|mỗi|mọi)\s+khách(?:\s+hàng)?`,
    String.raw`^\s*khách(?:\s+hàng)?\s+nào)(?:\s+(?:mà|vẫn|còn|đang|chưa|đã))*\s+$`,
  ].join('|'),
  'iu',
);
/** "Những khách còn nợ là Tâm An": nhóm chung nhưng rồi chỉ đích danh. */
const NAMES_CUSTOMER_AFTER =
  /[:(–—]|\s-\s|(?<!\p{L})(?:là|gồm|như|có(?! thể))(?!\p{L})/iu;

/** Mọi cụm nợ, xét trong vế câu của chính nó, đều thuộc một quy tắc chung. */
function isGeneralDebtRule(content: string): boolean {
  return [...content.matchAll(new RegExp(DEBT_STATE, 'giu'))].every((match) => {
    const before =
      content
        .slice(0, match.index)
        .split(/[,;:.!?]/)
        .at(-1) ?? '';
    const [after] = content
      .slice(match.index + match[0].length)
      .split(/[,;.!?]|\sthì(?!\p{L})/iu);
    return (
      GENERAL_RULE_BEFORE.test(before) && !NAMES_CUSTOMER_AFTER.test(after)
    );
  });
}

/**
 * Lớp chặn thứ hai sau chỉ dẫn cho mô hình: chỉ nhận ra các mẫu rõ ràng.
 * Thứ tự quan trọng — loại cụ thể đứng trước "số tiền" để báo đúng lý do.
 */
const FORBIDDEN_PATTERNS: ReadonlyArray<{
  pattern: RegExp;
  unless?: (content: string) => boolean;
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
    pattern: DEBT_STATE,
    unless: isGeneralDebtRule,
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
    ({ pattern, unless }) => pattern.test(content) && !unless?.(content),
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
