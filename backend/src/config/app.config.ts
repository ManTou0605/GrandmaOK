import { isEnabledOutsideProduction } from './non-production-flag';
import { parseTrustProxy } from './trust-proxy';

/** 整數設定的預設值與合法範圍。預設值為 V1.2 核准的數值。 */
const INTEGER_SETTINGS = {
  REGISTER_THROTTLE_LIMIT: { default: 20, min: 1, max: 10_000 },
  REGISTER_THROTTLE_TTL_MS: { default: 60_000, min: 1_000, max: 3_600_000 },
  HTTP_BODY_LIMIT: { default: 16 * 1024, min: 4 * 1024, max: 1024 * 1024 },
  PASSWORD_HASH_MAX_CONCURRENCY: { default: 4, min: 1, max: 16 },
  PASSWORD_HASH_MAX_QUEUE: { default: 50, min: 0, max: 1_000 },
  // Reviewer 核准 5 秒做為開發與測試環境的預設值；正式環境須另行驗收效能（CR-010）
  PASSWORD_HASH_QUEUE_TIMEOUT_MS: { default: 5_000, min: 100, max: 30_000 },
} as const;

type IntegerSetting = keyof typeof INTEGER_SETTINGS;
export type AppConfigKey = IntegerSetting | 'TRUST_PROXY';

/** 設定不合法。只帶有變數名稱，不含設定值。 */
export class AppConfigError extends Error {
  constructor(readonly key: AppConfigKey) {
    super(`${key} 設定不合法`);
    this.name = 'AppConfigError';
  }
}

/** 應用程式設定，同時做為 DI Token。建立時檢查所有設定，不合法就拋出 AppConfigError。 */
export class AppConfig {
  /** CR-011：Email Verification 完成前，正式環境無法以任何設定開啟。 */
  readonly registrationEnabled: boolean;
  readonly registerThrottleLimit: number;
  readonly registerThrottleTtlMs: number;
  readonly bodyLimitBytes: number;
  readonly hashMaxConcurrency: number;
  readonly hashMaxQueue: number;
  readonly hashQueueTimeoutMs: number;
  /** 信任的反向代理 IP 或 CIDR；空陣列代表不信任 X-Forwarded-For。 */
  readonly trustProxy: readonly string[];

  constructor(env: NodeJS.ProcessEnv) {
    this.registrationEnabled = isEnabledOutsideProduction(
      env.NODE_ENV,
      env.REGISTRATION_ENABLED,
    );
    this.registerThrottleLimit = readInteger(env, 'REGISTER_THROTTLE_LIMIT');
    this.registerThrottleTtlMs = readInteger(env, 'REGISTER_THROTTLE_TTL_MS');
    this.bodyLimitBytes = readInteger(env, 'HTTP_BODY_LIMIT');
    this.hashMaxConcurrency = readInteger(env, 'PASSWORD_HASH_MAX_CONCURRENCY');
    this.hashMaxQueue = readInteger(env, 'PASSWORD_HASH_MAX_QUEUE');
    this.hashQueueTimeoutMs = readInteger(
      env,
      'PASSWORD_HASH_QUEUE_TIMEOUT_MS',
    );

    const trustProxy = parseTrustProxy(env.TRUST_PROXY ?? '');
    if (!trustProxy) {
      throw new AppConfigError('TRUST_PROXY');
    }
    this.trustProxy = trustProxy;
  }
}

/** 未設定時使用預設值；空字串、小數、單位與超出範圍都視為不合法。 */
function readInteger(env: NodeJS.ProcessEnv, key: IntegerSetting): number {
  const setting = INTEGER_SETTINGS[key];
  const text = env[key];
  if (text === undefined) {
    return setting.default;
  }
  const value = /^\d{1,9}$/.test(text) ? Number(text) : NaN;
  if (!(value >= setting.min && value <= setting.max)) {
    throw new AppConfigError(key);
  }
  return value;
}
