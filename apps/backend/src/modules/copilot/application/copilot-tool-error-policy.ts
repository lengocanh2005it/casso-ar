import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';

// A tool failure is either worth one more attempt (the read source was
// momentarily unreachable) or not (the application already decided the
// outcome, or nothing identifies it as flaky).
export type ToolErrorKind = 'transient' | 'permanent';

// The structured result the model reads back instead of a raw error string.
export interface CopilotToolErrorPayload {
  kind: ToolErrorKind;
  errorCode: ErrorCode;
  // Kept as `error` (not `message`): the presentation mappers detect a failed
  // tool output with `'error' in output` to suppress insight cards/suggestions.
  error: string;
  hint: string;
  retryable: boolean;
  attempts: number;
  retryExhausted: boolean;
}

// Vietnamese guidance for the model: what it can do differently instead of
// repeating the same call blindly. User-facing text still comes from the model.
export const TOOL_ERROR_HINTS: Record<ErrorCode, string> = {
  [ErrorCode.VALIDATION_ERROR]:
    'Tham số chưa hợp lệ. Kiểm tra lại tên và giá trị tham số rồi gọi lại, hoặc hỏi người dùng để làm rõ.',
  [ErrorCode.NOT_FOUND]:
    'Không tìm thấy dữ liệu được yêu cầu. Thử tìm kiếm rộng hơn hoặc hỏi người dùng xác nhận khách hàng, hóa đơn.',
  [ErrorCode.UNAUTHORIZED]:
    'Phiên đăng nhập không hợp lệ. Hãy thông báo người dùng cần đăng nhập lại.',
  [ErrorCode.FORBIDDEN]:
    'Vai trò hiện tại không có quyền cho thao tác này. Đừng gọi lại cùng tool; hãy giải thích giới hạn quyền và đề xuất cách khác.',
  [ErrorCode.CONFLICT]:
    'Dữ liệu đã thay đổi hoặc đang ở trạng thái khác. Đọc lại trạng thái mới nhất trước khi tiếp tục.',
  [ErrorCode.RATE_LIMIT_EXCEEDED]:
    'Đã chạm giới hạn tần suất. Hãy chờ hoặc thông báo người dùng thử lại sau.',
  [ErrorCode.FILE_TOO_LARGE]:
    'Dữ liệu vượt quá kích thước cho phép. Thu hẹp phạm vi yêu cầu.',
  [ErrorCode.TENANT_MISMATCH]:
    'Dữ liệu không thuộc tổ chức hiện tại. Không thử lại; hãy hỏi người dùng xác nhận lại.',
  [ErrorCode.INTERNAL_SERVER_ERROR]:
    'Hệ thống tạm thời gặp sự cố. Có thể thử một tool đọc khác hoặc thông báo người dùng thử lại sau.',
  [ErrorCode.PLAN_LIMIT_EXCEEDED]:
    'Đã hết hạn mức gói dịch vụ. Thông báo người dùng nâng cấp gói hoặc liên hệ quản trị viên.',
  [ErrorCode.ALLOCATION_EXCEEDS_REMAINING]:
    'Số tiền phân bổ vượt quá số còn lại. Đọc lại khoản phải thu rồi điều chỉnh.',
  [ErrorCode.ALLOCATION_EXCEEDS_UNALLOCATED]:
    'Số tiền phân bổ vượt quá phần chưa phân bổ của thanh toán. Đọc lại thanh toán rồi điều chỉnh.',
  [ErrorCode.OPTIMISTIC_LOCK_CONFLICT]:
    'Dữ liệu vừa bị thay đổi bởi người khác. Đọc lại rồi thử lại một lần.',
  [ErrorCode.PAYMENT_CUSTOMER_UNRESOLVED]:
    'Thanh toán chưa gắn khách hàng. Hỏi người dùng chọn khách hàng thay vì đoán.',
  [ErrorCode.CUSTOMER_MISMATCH]:
    'Khách hàng của thanh toán và khoản phải thu không khớp. Hỏi người dùng xác nhận lại cặp thanh toán - khoản phải thu.',
  [ErrorCode.RECEIVABLE_NOT_FOUND]:
    'Không tìm thấy khoản phải thu. Tìm lại theo khách hàng hoặc hóa đơn, hoặc hỏi người dùng.',
  [ErrorCode.PAYMENT_NOT_FOUND]:
    'Không tìm thấy thanh toán. Hỏi người dùng mã giao dịch hoặc chọn lại từ danh sách.',
  [ErrorCode.ALLOCATION_NOT_FOUND]:
    'Không tìm thấy phân bổ. Đọc lại thanh toán để lấy phân bổ hiện tại.',
  [ErrorCode.ALLOCATION_ALREADY_UNDONE]:
    'Phân bổ đã được hoàn tác trước đó. Không cần làm lại; hãy báo người dùng trạng thái hiện tại.',
  [ErrorCode.DISPUTE_ALREADY_OPEN]:
    'Khoản phải thu đã có tranh chấp đang mở. Không tạo thêm; hãy giải thích trạng thái hiện tại.',
  [ErrorCode.RECEIVABLE_HAS_PAYMENTS]:
    'Khoản phải thu đã có thanh toán nên không thể hủy. Giải thích lý do cho người dùng.',
  [ErrorCode.TEMPLATE_IN_USE]:
    'Mẫu email đang được quy tắc sử dụng. Chọn mẫu khác hoặc hỏi người dùng.',
  [ErrorCode.EMAIL_SEND_FAILED]:
    'Gửi email thất bại. Không gửi lại ngay; thông báo người dùng kiểm tra cấu hình SMTP hoặc thử lại sau.',
  [ErrorCode.SMTP_CONNECTION_FAILED]:
    'Không kết nối được SMTP. Thông báo người dùng kiểm tra cấu hình email.',
  [ErrorCode.TOKEN_ENCRYPTION_FAILED]:
    'Không mã hóa được token. Thông báo người dùng cấu hình kết nối cần được kiểm tra.',
  [ErrorCode.IDEMPOTENCY_KEY_REUSED]:
    'Yêu cầu trùng khóa idempotency với nội dung khác. Không gửi lại y hệt; hãy đổi nội dung hoặc hỏi người dùng.',
  [ErrorCode.INVALID_PLAN_TRANSITION]:
    'Không thể chuyển sang gói đó từ gói hiện tại. Đề xuất gói hợp lệ.',
  [ErrorCode.ORGANIZATION_LOCKED]:
    'Tổ chức đang bị khóa. Không thử lại; hướng dẫn người dùng liên hệ quản trị.',
  [ErrorCode.MEMBER_BLOCKED]:
    'Thành viên đang bị chặn. Không thử lại; hướng dẫn người dùng liên hệ quản trị tổ chức.',
  [ErrorCode.ORGANIZATION_PENDING_REVIEW]:
    'Tổ chức đang chờ duyệt. Thông báo người dùng chờ kết quả duyệt.',
  [ErrorCode.ORGANIZATION_REJECTED]:
    'Tổ chức đã bị từ chối. Thông báo người dùng liên hệ quản trị.',
  [ErrorCode.EMAIL_NOT_VERIFIED]:
    'Email chưa được xác thực. Hướng dẫn người dùng xác thực email trước.',
  [ErrorCode.ATTACHMENT_NOT_FOUND]:
    'Không tìm thấy tệp đính kèm. Hỏi người dùng tệp khác hoặc bỏ đính kèm.',
};

const TRANSIENT_NETWORK_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'EAI_AGAIN',
  'ENOTFOUND',
]);
const TRANSIENT_ERROR_NAMES = new Set([
  'TimeoutError',
  'HeadersTimeoutError',
  'BodyTimeoutError',
  'ConnectTimeoutError',
]);
// Postgres SQLSTATE classes: 08 connection exception, 40 transaction
// rollback (serialization failure / deadlock), 53 insufficient resources,
// 57 operator intervention (e.g. the server terminated the connection).
const TRANSIENT_SQLSTATE_CLASSES = new Set(['08', '40', '53', '57']);

function codeOf(error: object): string | undefined {
  if ('code' in error && typeof error.code === 'string') return error.code;
  return undefined;
}

function isTransient(error: object, depth: number): boolean {
  if (depth > 3) return false;
  const code = codeOf(error);
  if (code && TRANSIENT_NETWORK_CODES.has(code)) return true;
  // A 5-char code is a PostgreSQL SQLSTATE, authoritative over socket codes:
  // 23505 (unique violation) is a business conflict, not a flaky connection.
  if (code && /^[0-9A-Z]{5}$/.test(code)) {
    return TRANSIENT_SQLSTATE_CLASSES.has(code.slice(0, 2));
  }
  if ('name' in error && typeof error.name === 'string') {
    if (TRANSIENT_ERROR_NAMES.has(error.name)) return true;
  }
  if (
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 500
  ) {
    return true;
  }
  // node-postgres wraps the real socket/database failure in driverError.
  if ('driverError' in error && typeof error.driverError === 'object') {
    if (
      error.driverError !== null &&
      isTransient(error.driverError, depth + 1)
    ) {
      return true;
    }
  }
  if ('cause' in error && typeof error.cause === 'object') {
    if (error.cause !== null && isTransient(error.cause, depth + 1)) {
      return true;
    }
  }
  return false;
}

// An AppError is a decision made by the application (a business rule, a
// validation failure): retrying repeats the decision. It counts as transient
// only when it wraps an infrastructure failure in its cause, e.g.
// INTERNAL_SERVER_ERROR from a dropped connection.
// Anything unidentifiable is permanent on purpose: retrying an unknown
// failure is riskier than surfacing it, and the model can still re-plan.
export function classifyToolError(error: unknown): ToolErrorKind {
  if (error instanceof AppError) {
    // INTERNAL_SERVER_ERROR is the infrastructure code (a dropped connection
    // often surfaces as it, with or without a cause attached); every other
    // code is a business decision that a retry would just repeat.
    return error.errorCode === ErrorCode.INTERNAL_SERVER_ERROR
      ? 'transient'
      : 'permanent';
  }
  return typeof error === 'object' && error !== null && isTransient(error, 0)
    ? 'transient'
    : 'permanent';
}

// A raw error message can carry SQL, hosts or stack details; only an
// AppError message is already written for humans.
function sanitizedMessage(error: unknown, kind: ToolErrorKind): string {
  if (error instanceof AppError) return error.message;
  return kind === 'transient'
    ? 'Nguồn dữ liệu tạm thời không phản hồi; có thể thử lại.'
    : 'Không xử lý được yêu cầu với dữ liệu hiện có.';
}

export function toolErrorPayload(
  error: unknown,
  retryable: boolean,
  attempts: number,
  retryExhausted: boolean,
): CopilotToolErrorPayload {
  const kind = classifyToolError(error);
  const errorCode =
    error instanceof AppError
      ? error.errorCode
      : ErrorCode.INTERNAL_SERVER_ERROR;
  const hint =
    kind === 'transient' && !retryExhausted
      ? retryable
        ? 'Lỗi tạm thời; tool này sẽ được thử lại.'
        : 'Lỗi tạm thời và thao tác này không được tự động thử lại. Kiểm tra trạng thái trước khi gọi lại, hoặc hỏi người dùng.'
      : TOOL_ERROR_HINTS[errorCode];
  return {
    kind,
    errorCode,
    error: sanitizedMessage(error, kind),
    hint,
    retryable,
    attempts,
    retryExhausted,
  };
}
