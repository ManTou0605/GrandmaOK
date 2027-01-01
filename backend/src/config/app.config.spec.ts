import { classifyStartupError, formatStartupError } from '../startup-error';
import { AppConfig, AppConfigError } from './app.config';

/** 建立設定並回傳不合法的變數名稱；合法時回傳 undefined。 */
function findInvalidKey(env: NodeJS.ProcessEnv): string | undefined {
  try {
    new AppConfig(env);
    return undefined;
  } catch (error) {
    if (error instanceof AppConfigError) {
      return error.key;
    }
    throw error;
  }
}

describe('AppConfig', () => {
  it('should use the approved defaults and stay closed', () => {
    expect({ ...new AppConfig({}) }).toEqual({
      registrationEnabled: false,
      registerThrottleLimit: 20,
      registerThrottleTtlMs: 60_000,
      bodyLimitBytes: 16_384,
      hashMaxConcurrency: 4,
      hashMaxQueue: 50,
      hashQueueTimeoutMs: 5_000,
      trustProxy: [],
    });
  });

  describe('U17 invalid settings stop the startup', () => {
    it.each([
      ['REGISTER_THROTTLE_LIMIT', ['0', '10001'], ['1', '10000']],
      ['REGISTER_THROTTLE_TTL_MS', ['999', '3600001'], ['1000', '3600000']],
      ['HTTP_BODY_LIMIT', ['4095', '1048577', '16kb'], ['4096', '1048576']],
      ['PASSWORD_HASH_MAX_CONCURRENCY', ['0', '17'], ['1', '16']],
      ['PASSWORD_HASH_MAX_QUEUE', ['1001'], ['0', '1000']],
      [
        'PASSWORD_HASH_QUEUE_TIMEOUT_MS',
        ['0', '99', '30001'],
        ['100', '30000'],
      ],
    ])('%s', (key, invalid, valid) => {
      const common = ['', ' ', '-1', '4.5', '1e3', '0x10', 'NaN', 'Infinity'];
      for (const value of [...common, ...invalid, '9999999999999']) {
        expect([value, findInvalidKey({ [key]: value })]).toEqual([value, key]);
      }
      for (const value of valid) {
        expect(findInvalidKey({ [key]: value })).toBeUndefined();
      }
    });

    it.each([
      'true',
      'TRUE',
      '1',
      '*',
      'all',
      'loopback',
      'uniquelocal',
      'proxy.example.com',
      '0.0.0.0/0',
      '0.0.0.0/1',
      '128.0.0.0/7',
      '10.0.0.0/33',
      '10.0.0.0/08',
      '10.0.0.0/',
      '10.0.0.0/8/8',
      '10.0.0.0/255.0.0.0',
      '10.0.0.256',
      '::/0',
      '::/32',
      '::ffff:0:0/96',
      '::ffff:10.0.0.1',
      '0:0:0:0:0:ffff::/96',
      '::1/64',
      '2001:db8::/31',
      'fe80::1%eth0',
      '10.0.0.1,',
      '10.0.0.1,true',
    ])('TRUST_PROXY=%s', (value) => {
      expect(findInvalidKey({ TRUST_PROXY: value })).toBe('TRUST_PROXY');
    });

    it('should report only the variable name, never its value', () => {
      const value = 'FAKE_SECRET';
      let error: unknown;
      try {
        new AppConfig({ TRUST_PROXY: value });
      } catch (caught) {
        error = caught;
      }
      const text = formatStartupError(classifyStartupError(error));

      expect(text).toContain('TRUST_PROXY：設定不合法');
      expect(text + String(error)).not.toContain(value);
    });
  });

  it.each([
    ['', []],
    ['  ', []],
    ['127.0.0.1', ['127.0.0.1']],
    ['10.0.0.0/8, 192.168.1.1', ['10.0.0.0/8', '192.168.1.1']],
    ['::1,2001:db8::/32', ['::1', '2001:db8::/32']],
  ])('should accept explicit proxies: "%s"', (value, expected) => {
    expect(new AppConfig({ TRUST_PROXY: value }).trustProxy).toEqual(expected);
  });

  describe('CR-011 registration is closed unless explicitly enabled', () => {
    const isEnabled = (NODE_ENV?: string, REGISTRATION_ENABLED?: string) =>
      new AppConfig({ NODE_ENV, REGISTRATION_ENABLED }).registrationEnabled;

    it.each(['development', 'test'])('may be enabled in %s', (nodeEnv) => {
      expect(isEnabled(nodeEnv, 'true')).toBe(true);
    });

    it.each(['production', ' PRODUCTION ', undefined, '', 'prod', 'staging'])(
      'cannot be enabled when NODE_ENV is %p',
      (nodeEnv) => {
        expect(isEnabled(nodeEnv, 'true')).toBe(false);
      },
    );

    it.each([undefined, '', 'false', '1', 'yes', 'on', 'ture'])(
      'is closed when REGISTRATION_ENABLED is %p',
      (flag) => {
        expect(isEnabled('development', flag)).toBe(false);
        expect(isEnabled('test', flag)).toBe(false);
      },
    );
  });
});
