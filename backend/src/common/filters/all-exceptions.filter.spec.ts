import {
  type ArgumentsHost,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { SafeLogger } from '../../safe-logger';
import { AppError, RequestCancelledError } from '../errors/app-error';
import { AllExceptionsFilter } from './all-exceptions.filter';

const SECRET = 'FAKE_SECRET';
const REQUEST_ID = '00000000-0000-4000-8000-000000000000';
const ROUTE = '/api/v1/auth/register';

function prismaError(code: string, cause: Record<string, unknown> = {}) {
  return new PrismaClientKnownRequestError(`${SECRET} message`, {
    code,
    clientVersion: '7.10.1',
    meta: {
      driverAdapterError: {
        cause: { detail: `Failing row contains (${SECRET})`, ...cause },
      },
    },
  });
}

/** body-parser 使用 http-errors 產生的錯誤。 */
const httpError = (status: number, expose = status < 500) =>
  Object.assign(new Error(SECRET), { status, expose, body: SECRET });

describe('AllExceptionsFilter', () => {
  let output: string;
  const response = {
    headersSent: false,
    destroyed: false,
    getHeader: () => REQUEST_ID,
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };

  beforeEach(() => {
    output = '';
    jest.clearAllMocks();
    Object.assign(response, { headersSent: false, destroyed: false });
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, 'write').mockImplementation((chunk) => {
        output += chunk.toString();
        return true;
      });
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    response.status.mockReturnThis();
  });

  function handle(exception: unknown, url = `${ROUTE}?token=${SECRET}`) {
    const request = {
      method: 'POST',
      originalUrl: url,
      headers: { authorization: SECRET },
      body: { password: SECRET },
    };
    const host = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;
    new AllExceptionsFilter(new SafeLogger({ colors: false })).catch(
      exception,
      host,
    );
    const body = (response.json.mock.calls as unknown[][]).at(-1)?.[0];

    // 任何情況的回應與日誌都不得含有模擬機密或 stack
    expect(JSON.stringify(body) ?? '').not.toContain(SECRET);
    expect(output).not.toContain(SECRET);
    expect(output).not.toMatch(/\n\s+at /);
    return body as { error: { code: string; message: string }; path: string };
  }

  it.each<[string, unknown, number, string]>([
    ['bad JSON', new BadRequestException(SECRET), 400, 'BAD_REQUEST'],
    ['other 4xx', new ForbiddenException(SECRET), 403, 'BAD_REQUEST'],
    ['bad encoding', httpError(415), 400, 'BAD_REQUEST'],
    ['no route', new NotFoundException(SECRET), 404, 'NOT_FOUND'],
    ['large body', httpError(413), 413, 'PAYLOAD_TOO_LARGE'],
    ['throttled', new ThrottlerException(SECRET), 429, 'TOO_MANY_REQUESTS'],
    ['role', new AppError('ROLE_NOT_CONFIGURED'), 500, 'ROLE_NOT_CONFIGURED'],
    ['busy', new AppError('SERVER_BUSY'), 503, 'SERVER_BUSY'],
    [
      'framework 5xx',
      new InternalServerErrorException(SECRET),
      500,
      'INTERNAL_ERROR',
    ],
    ['not exposed', httpError(400, false), 500, 'INTERNAL_ERROR'],
    ['unknown error', new Error(SECRET), 500, 'INTERNAL_ERROR'],
    ['thrown string', SECRET, 500, 'INTERNAL_ERROR'],
    ['undefined', undefined, 500, 'INTERNAL_ERROR'],
  ])('U11 should map %s', (_name, exception, status, code) => {
    const body = handle(exception);

    expect(response.status).toHaveBeenCalledWith(status);
    expect(body.error.code).toBe(code);
    expect(output).toContain(`[HTTP] POST ${ROUTE} ${status} ${code}`);
    expect(output).toContain(`requestId=${REQUEST_ID}`);
  });

  describe('CR-020 framework exceptions keep their status', () => {
    const SAFE_BODY = { code: 'BAD_REQUEST', message: '無法處理此請求' };

    it.each([
      new UnauthorizedException(SECRET),
      new ForbiddenException({ message: SECRET, [SECRET]: SECRET }),
      new ConflictException(SECRET, { cause: new Error(SECRET) }),
      ...[402, 405, 406, 408, 410, 412, 415, 422, 451, 499].map(
        (status) => new HttpException(SECRET, status),
      ),
    ])('%#: %p', (exception) => {
      const status = exception.getStatus();
      // 註冊 API 的局部規則只影響 Body 解析，因此兩種路由的結果相同
      for (const url of [ROUTE, '/api/v1/health', '/api/v1/other']) {
        expect(handle(exception, url).error).toEqual(SAFE_BODY);
        expect(response.status).toHaveBeenLastCalledWith(status);
      }
      expect(output).toContain(
        `[HTTP] POST ${ROUTE} ${status} BAD_REQUEST requestId=${REQUEST_ID}`,
      );
      expect(output).toContain(`[HTTP] POST unknown ${status} BAD_REQUEST`);
    });

    it('should not report a framework 409 as a duplicate account', () => {
      const body = handle(new ConflictException(SECRET));
      expect(body.error.code).not.toBe('ACCOUNT_ALREADY_EXISTS');
    });

    it('should keep the message of a real bad request', () => {
      expect(handle(new BadRequestException(SECRET)).error).toEqual({
        code: 'BAD_REQUEST',
        message: '請求格式不正確',
      });
    });

    it.each([399, 401.5, 600, NaN])(
      'should not trust the status %p',
      (status) => {
        handle(new HttpException(SECRET, status));
        expect(response.status).toHaveBeenCalledWith(500);
      },
    );
  });

  describe('CR-020 body errors', () => {
    it.each<[string, number, number]>([
      [ROUTE, 415, 400],
      [`${ROUTE}/?x=1`, 415, 400],
      [ROUTE, 413, 413],
      ['/api/v1/health', 415, 415],
      ['/api/v1/health', 413, 413],
      ['/api/v1/health', 400, 400],
      ['/api/v1/other', 415, 415],
    ])('%s: %i should return %i', (url, status, expected) => {
      handle(httpError(status), url);
      expect(response.status).toHaveBeenCalledWith(expected);
    });
  });

  it.each<[string, unknown, string, string]>([
    [
      'a CHECK violation',
      prismaError('P2039', { kind: 'postgres', originalCode: '23514' }),
      'INTERNAL_ERROR',
      'DATABASE_CONSTRAINT',
    ],
    [
      'a unique violation',
      prismaError('P2002', { originalCode: '23505' }),
      'INTERNAL_ERROR',
      'DATABASE_CONSTRAINT',
    ],
    [
      'another database error',
      prismaError('P2039', { kind: 'postgres', originalCode: '42P01' }),
      'INTERNAL_ERROR',
      'DATABASE_ERROR',
    ],
    [
      'an unreachable database',
      prismaError('P1001', { kind: 'DatabaseNotReachable' }),
      'SERVICE_UNAVAILABLE',
      'DATABASE_UNAVAILABLE',
    ],
    [
      'a transaction timeout',
      prismaError('P2028'),
      'SERVICE_UNAVAILABLE',
      'DATABASE_UNAVAILABLE',
    ],
    [
      'a lost connection',
      new Error('Connection terminated unexpectedly'),
      'SERVICE_UNAVAILABLE',
      'DATABASE_UNAVAILABLE',
    ],
  ])('U11 should classify %s in the log only', (_name, error, code, reason) => {
    const body = handle(error);

    expect(body.error.code).toBe(code);
    expect(JSON.stringify(body)).not.toContain('DATABASE');
    expect(output).toContain(`${code}（${reason}）`);
  });

  it('should return the approved format', () => {
    const details = [{ field: 'password', reasons: ['固定文字'] }];
    const body = handle(new AppError('VALIDATION_ERROR', details));

    expect(body).toEqual({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: '輸入資料不正確', details },
      path: ROUTE,
      timestamp: expect.any(String) as string,
    });
  });

  it.each([`/${SECRET}`, `${ROUTE}/${SECRET}`, `/api/v1/health%0a${SECRET}`])(
    'CR-008 should not expose the unknown URL %s',
    (url) => {
      expect(handle(new Error(SECRET), url).path).toBe('unknown');
      expect(output).toContain('POST unknown 500');
    },
  );

  it('should not write to a closed or already started response', () => {
    handle(new RequestCancelledError());
    response.destroyed = true;
    handle(new Error(SECRET));
    Object.assign(response, { destroyed: false, headersSent: true });
    handle(new Error(SECRET));

    expect(response.json).not.toHaveBeenCalled();
    expect(output).toContain(`POST ${ROUTE} REQUEST_CANCELLED`);
  });

  it('should handle an error whose properties throw', () => {
    const hostile = new Proxy(new Error(), {
      get() {
        throw new Error(SECRET);
      },
      getPrototypeOf() {
        throw new Error(SECRET);
      },
    });

    expect(handle(hostile).error.code).toBe('INTERNAL_ERROR');
  });
});
