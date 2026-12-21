import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import {
  classifyToolError,
  TOOL_ERROR_HINTS,
  toolErrorPayload,
} from './copilot-tool-error-policy';

function withCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

function queryFailed(driverCode: string, message = 'query failed'): Error {
  return Object.assign(new Error(message), {
    name: 'QueryFailedError',
    driverError: Object.assign(new Error(message), { code: driverCode }),
  });
}

function transientError(): Error {
  return Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
}

describe('classifyToolError', () => {
  it.each([
    withCode('socket timeout', 'ETIMEDOUT'),
    withCode('reset by peer', 'ECONNRESET'),
    withCode('connection refused', 'ECONNREFUSED'),
    Object.assign(new Error('TimeoutError: request aborted'), {
      name: 'TimeoutError',
    }),
    Object.assign(new Error('Headers Timeout Error'), {
      name: 'HeadersTimeoutError',
    }),
  ])('classifies %s as transient', (error) => {
    expect(classifyToolError(error)).toBe('transient');
  });

  it.each([
    queryFailed('08006', 'connection failure'),
    queryFailed('57P01', 'terminating connection'),
    queryFailed('53300', 'too many connections'),
    queryFailed('40001', 'serialization failure'),
  ])('classifies a %s database error as transient', (error) => {
    expect(classifyToolError(error)).toBe('transient');
  });

  it('classifies a 5xx provider error as transient', () => {
    expect(
      classifyToolError(
        Object.assign(new Error('upstream unavailable'), {
          status: 503,
        }),
      ),
    ).toBe('transient');
  });

  it('classifies an AppError with a business code as permanent even when it wraps a connection cause', () => {
    // The application layer decided this outcome; retrying would repeat a
    // decision, not a flaky connection.
    expect(
      classifyToolError(
        new AppError(
          ErrorCode.NOT_FOUND,
          'Không tìm thấy khoản phải thu.',
          undefined,
          { cause: withCode('socket hang up', 'ECONNRESET') },
        ),
      ),
    ).toBe('permanent');
  });

  it('treats every AppError as permanent, even one wrapping a 5xx', () => {
    // AppErrors are decisions made by the application; no producer retries
    // them, so an infrastructure-looking cause must not make one transient.
    expect(
      classifyToolError(
        new AppError(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Lỗi hệ thống.',
          undefined,
          { cause: queryFailed('08006') },
        ),
      ),
    ).toBe('permanent');
    expect(
      classifyToolError(
        new AppError(ErrorCode.INTERNAL_SERVER_ERROR, 'Lỗi hệ thống.'),
      ),
    ).toBe('permanent');
  });

  it.each([
    new AppError(ErrorCode.VALIDATION_ERROR, 'Tham số không hợp lệ.'),
    new AppError(ErrorCode.FORBIDDEN, 'Không có quyền.'),
    queryFailed('23505', 'duplicate key'),
    withCode('operation not permitted', 'EPERM'),
    withCode('getaddrinfo ENOTFOUND bad-host', 'ENOTFOUND'),
    new Error('unexpected boom'),
    'not even an error',
    null,
  ])('classifies %s as permanent (unknown is not retried)', (error) => {
    expect(classifyToolError(error)).toBe('permanent');
  });
});

describe('toolErrorPayload', () => {
  it('returns a structured, Vietnamese, user-safe payload for a permanent AppError', () => {
    const payload = toolErrorPayload(
      new AppError(ErrorCode.FORBIDDEN, 'Không có quyền truy cập.'),
      { kind: 'permanent', retryable: false, attempts: 1, retried: false },
    );

    expect(payload).toEqual({
      kind: 'permanent',
      errorCode: ErrorCode.FORBIDDEN,
      error: 'Không có quyền truy cập.',
      hint: TOOL_ERROR_HINTS[ErrorCode.FORBIDDEN],
      retryable: false,
      attempts: 1,
      retryExhausted: false,
    });
    expect(payload.hint).toContain('quyền');
  });

  it('never leaks a raw unknown error message to the model', () => {
    const payload = toolErrorPayload(
      withCode('connect ECONNREFUSED 10.0.0.5:5432', 'ECONNREFUSED'),
      { kind: 'transient', retryable: true, attempts: 3, retried: true },
    );

    expect(payload.kind).toBe('transient');
    expect(payload.errorCode).toBe(ErrorCode.INTERNAL_SERVER_ERROR);
    expect(payload.retryable).toBe(true);
    expect(payload.attempts).toBe(3);
    expect(payload.retryExhausted).toBe(true);
    expect(payload.error).not.toContain('ECONNREFUSED');
    expect(payload.error).not.toContain('10.0.0.5');
    expect(payload.hint).toContain('thử lại');
  });

  it('gives a write-tool transient failure a check-state hint instead of a retry claim', () => {
    const payload = toolErrorPayload(withCode('boom', 'ETIMEDOUT'), {
      kind: 'transient',
      retryable: false,
      attempts: 1,
      retried: false,
    });

    expect(payload.kind).toBe('transient');
    expect(payload.retryable).toBe(false);
    expect(payload.retryExhausted).toBe(false);
    expect(payload.hint).toContain('Kiểm tra trạng thái');
    expect(payload.hint).toContain('không được tự động thử lại');
  });

  it('marks a read-tool transient failure as retry-exhausted only after a real retry', () => {
    const exhausted = toolErrorPayload(transientError(), {
      kind: 'transient',
      retryable: true,
      attempts: 3,
      retried: true,
    });
    expect(exhausted.retryExhausted).toBe(true);
    expect(exhausted.hint).toContain('Đã thử lại');

    // A read tool with no retry left in the budget was not retried, so it must
    // not claim the retries were exhausted.
    const noBudget = toolErrorPayload(transientError(), {
      kind: 'transient',
      retryable: true,
      attempts: 1,
      retried: false,
    });
    expect(noBudget.retryExhausted).toBe(false);
  });

  it('has a hint for every documented error code', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(TOOL_ERROR_HINTS[code]).toEqual(expect.any(String));
      expect(TOOL_ERROR_HINTS[code].length).toBeGreaterThan(0);
    }
  });
});
