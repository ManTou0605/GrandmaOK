import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
} from '@prisma/client/runtime/client';
import {
  classifyStartupError,
  formatStartupError,
  STARTUP_ERRORS,
} from './startup-error';

const SECRET = 'FAKE_SECRET';
const URL_WITH_SECRET = `postgresql://user:${SECRET}@db.example:5432/app`;

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new PrismaClientKnownRequestError(URL_WITH_SECRET, {
    code,
    clientVersion: '7.10.1',
    meta,
  });
}

function driverError(kind: unknown) {
  return prismaError('P2010', {
    driverAdapterError: { cause: { kind, url: URL_WITH_SECRET } },
  });
}

function listenError(code: unknown) {
  return Object.assign(new Error(URL_WITH_SECRET), { code, syscall: 'listen' });
}

/** 分類結果轉成日誌文字後，不得含有模擬機密。 */
function expectSafe(error: unknown, expected: keyof typeof STARTUP_ERRORS) {
  const code = classifyStartupError(error);
  expect(code).toBe(expected);
  expect(formatStartupError(code)).not.toContain(SECRET);
}

describe('classifyStartupError', () => {
  describe('known errors', () => {
    it('should classify a missing DATABASE_URL', () => {
      const error = new TypeError(
        'Configuration key "DATABASE_URL" does not exist',
      );
      expectSafe(error, 'DATABASE_URL_MISSING');
    });

    it('should classify an invalid DATABASE_URL', () => {
      expectSafe(prismaError('ERR_INVALID_URL'), 'ERR_INVALID_URL');
    });

    it.each([
      'DatabaseNotReachable',
      'AuthenticationFailed',
      'DatabaseDoesNotExist',
      'DatabaseAccessDenied',
      'TlsConnectionError',
      'TooManyConnections',
      'SocketTimeout',
    ] as const)('should classify the driver cause %s', (kind) => {
      expectSafe(driverError(kind), kind);
    });

    it('should classify other Prisma errors without their content', () => {
      expectSafe(prismaError('P2002'), 'DATABASE_ERROR');
      expectSafe(driverError('UniqueConstraintViolation'), 'DATABASE_ERROR');
      expectSafe(
        new PrismaClientInitializationError(URL_WITH_SECRET, '7.10.1'),
        'DATABASE_INIT_FAILED',
      );
    });

    it.each(['EADDRINUSE', 'EACCES', 'EADDRNOTAVAIL'] as const)(
      'should classify the listen error %s',
      (code) => {
        expectSafe(listenError(code), code);
      },
    );
  });

  describe('secrets never reach the output', () => {
    it('should not output a secret in the message', () => {
      expectSafe(new Error(URL_WITH_SECRET), 'UNKNOWN');
    });

    it('should not output a forged stack frame in the message', () => {
      const error = new Error(`boom\n    at ${SECRET}:1:1`);
      error.stack = `Error: boom\n    at ${SECRET}:1:1\n    at ${URL_WITH_SECRET}:2:2`;

      expectSafe(error, 'UNKNOWN');
    });

    it('should not output a secret used as the name, code or driver kind', () => {
      const named = Object.assign(new Error('boom'), { name: SECRET });
      expectSafe(named, 'UNKNOWN');
      expectSafe(Object.assign(new Error('boom'), { code: SECRET }), 'UNKNOWN');
      expectSafe(listenError(SECRET), 'UNKNOWN');
      expectSafe(prismaError(SECRET), 'DATABASE_ERROR');
      expectSafe(driverError(SECRET), 'DATABASE_ERROR');
    });

    it('should not output meta, cause or custom properties', () => {
      const error = new Error('boom', { cause: URL_WITH_SECRET });
      Object.assign(error, {
        meta: { url: URL_WITH_SECRET },
        connectionString: URL_WITH_SECRET,
      });

      expectSafe(error, 'UNKNOWN');
    });

    it('should require the exact DATABASE_URL message', () => {
      const other = `Configuration key "${SECRET}" does not exist`;
      expectSafe(new TypeError(other), 'UNKNOWN');
      expectSafe(
        new Error('Configuration key "DATABASE_URL" does not exist'),
        'UNKNOWN',
      );
    });

    it('should not match inherited property names', () => {
      expectSafe(listenError('toString'), 'UNKNOWN');
      expectSafe(driverError('__proto__'), 'DATABASE_ERROR');
    });

    it('should require syscall listen for a listen error', () => {
      expectSafe(
        Object.assign(new Error('boom'), { code: 'EADDRINUSE' }),
        'UNKNOWN',
      );
    });
  });

  describe('unusual values', () => {
    it('should fall back when a getter throws', () => {
      const error = new TypeError('boom');
      Object.defineProperty(error, 'message', {
        get() {
          throw new Error(URL_WITH_SECRET);
        },
      });
      const prisma = prismaError('P2010');
      Object.defineProperty(prisma, 'meta', {
        get() {
          throw new Error(URL_WITH_SECRET);
        },
      });

      expectSafe(error, 'UNKNOWN');
      expectSafe(prisma, 'UNKNOWN');
    });

    it('should fall back when every operation on a proxy throws', () => {
      const hostile = new Proxy(
        {},
        {
          get() {
            throw new Error(URL_WITH_SECRET);
          },
          getPrototypeOf() {
            throw new Error(URL_WITH_SECRET);
          },
        },
      );

      expectSafe(hostile, 'UNKNOWN');
    });

    it.each([undefined, null, URL_WITH_SECRET, 1, Symbol(SECRET), {}])(
      'should fall back for a thrown value that is not an error (case %#)',
      (value) => {
        expectSafe(value, 'UNKNOWN');
      },
    );
  });
});
