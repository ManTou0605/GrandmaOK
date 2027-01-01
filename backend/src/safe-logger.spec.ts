import { Logger } from '@nestjs/common';
import { SafeLogger } from './safe-logger';

const SECRET = 'FAKE_SECRET';
const URL_WITH_SECRET = `postgresql://user:${SECRET}@db.example:5432/app`;

describe('SafeLogger', () => {
  let output: string;
  let logger: SafeLogger;

  beforeEach(() => {
    output = '';
    const capture = (chunk: string | Uint8Array) => {
      output += chunk.toString();
      return true;
    };
    jest.spyOn(process.stdout, 'write').mockImplementation(capture);
    jest.spyOn(process.stderr, 'write').mockImplementation(capture);
    jest.spyOn(console, 'error').mockImplementation((value: unknown) => {
      output += String(value);
    });
    logger = new SafeLogger({ colors: false });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Logger.overrideLogger(new Logger());
  });

  it('should hide an error object, its stack and its context', () => {
    const error = new Error(URL_WITH_SECRET);
    logger.error(error, error.stack, 'ExceptionHandler');
    logger.error(URL_WITH_SECRET, `Error: x\n    at ${SECRET}:1:1`);

    expect(output).toContain('[ExceptionHandler] 錯誤內容已隱藏（UNKNOWN：');
    expect(output).not.toContain(SECRET);
  });

  it('should not print an unknown value as the context', () => {
    logger.error('boom', URL_WITH_SECRET);
    logger.warn('boom', URL_WITH_SECRET);

    expect(output).toContain('錯誤內容已隱藏');
    expect(output).toContain('警告內容已隱藏');
    expect(output).not.toContain(SECRET);
  });

  it('should hide warn and fatal messages', () => {
    logger.warn(URL_WITH_SECRET, 'NestApplication');
    logger.fatal(new Error(URL_WITH_SECRET), 'NestApplication');

    expect(output).toContain('[NestApplication] 警告內容已隱藏');
    expect(output).toContain('[NestApplication] 錯誤內容已隱藏');
    expect(output).not.toContain(SECRET);
  });

  it('should protect the static Logger used by NestJS', () => {
    Logger.overrideLogger(logger);
    const error = new Error(URL_WITH_SECRET);

    Logger.error('Error happened during shutdown', error.stack, 'NestFactory');
    new Logger('ExceptionHandler').error(error);

    expect(output).toContain('[NestFactory] 錯誤內容已隱藏');
    expect(output).toContain('[ExceptionHandler] 錯誤內容已隱藏');
    expect(output).not.toContain(SECRET);
  });

  it('should not throw for a hostile object', () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error(URL_WITH_SECRET);
        },
      },
    );

    expect(() => logger.error(hostile, 'ExceptionHandler')).not.toThrow();
    expect(output).toContain('錯誤內容已隱藏（UNKNOWN：');
    expect(output).not.toContain(SECRET);
  });

  it('should keep informational logs unchanged', () => {
    logger.log('Mapped {/api/v1/health, GET} route', 'RouterExplorer');
    logger.log('PostgreSQL connected successfully', 'PrismaService');

    expect(output).toContain('[RouterExplorer] Mapped {/api/v1/health, GET}');
    expect(output).toContain('[PrismaService] PostgreSQL connected');
  });

  it('should report startup failures with fixed text', () => {
    logger.reportStartupFailure('listen', 'EADDRINUSE');
    logger.reportCloseFailure('UNKNOWN');
    logger.reportForcedExit(5);

    expect(output).toContain(
      '[Bootstrap] 後端啟動失敗（階段：listen）：EADDRINUSE：PORT 已被其他程式使用',
    );
    expect(output).toContain('[Bootstrap] 啟動失敗後無法正常關閉：UNKNOWN：');
    expect(output).toContain('[Bootstrap] 關閉資源超過 5 秒，強制結束');
  });
});
