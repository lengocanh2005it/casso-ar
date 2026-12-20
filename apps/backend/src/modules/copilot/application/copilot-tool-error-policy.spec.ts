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

  it('classifies an AppError wrapping a 5xx as transient', () => {
    expect(
      classifyToolError(
        new AppError(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Lỗi hệ thống.',
          undefined,
          { cause: queryFailed('08006') },
        ),
      ),
    ).toBe('transient');
    // A provider/database failure often surfaces as INTERNAL_SERVER_ERROR
    // without the cause being attached; the code alone is enough.
    expect(
      classifyToolError(
        new AppError(ErrorCode.INTERNAL_SERVER_ERROR, 'Lỗi hệ thống.'),
      ),
    ).toBe('transient');
  });

  it.each([
    new AppError(ErrorCode.VALIDATION_ERROR, 'Tham số không hợp lệ.'),
    new AppError(ErrorCode.FORBIDDEN, 'Không có quyền.'),
    queryFailed('23505', 'duplicate key'),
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
      false,
      1,
      false,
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
      true,
      3,
      true,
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

  it('gives a non-retryable transient failure a re-call hint instead of a retry claim', () => {
    const payload = toolErrorPayload(
      withCode('boom', 'ETIMEDOUT'),
      false,
      1,
      false,
    );

    expect(payload.kind).toBe('transient');
    expect(payload.retryable).toBe(false);
    expect(payload.retryExhausted).toBe(false);
    expect(payload.hint).toContain('gọi lại');
    expect(payload.hint).toContain('không được tự động thử lại');
  });

  it('has a hint for every documented error code', () => {
    for (const code of Object.values(ErrorCode)) {
      expect(TOOL_ERROR_HINTS[code]).toEqual(expect.any(String));
      expect(TOOL_ERROR_HINTS[code].length).toBeGreaterThan(0);
    }
  });
});
