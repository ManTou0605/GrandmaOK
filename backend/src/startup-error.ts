import {
  PrismaClientInitializationError,
  PrismaClientKnownRequestError,
} from '@prisma/client/runtime/client';

/**
 * 啟動錯誤的固定分類。日誌只會輸出這裡的代碼與說明，不會輸出錯誤物件的任何內容。
 * 新增分類時，代碼與說明都必須是固定文字。
 */
export const STARTUP_ERRORS = {
  DATABASE_URL_MISSING: 'DATABASE_URL 未設定',
  ERR_INVALID_URL: 'DATABASE_URL 格式錯誤，或密碼的特殊字元沒有做 URL 編碼',
  DatabaseNotReachable: '資料庫未啟動，或 Host、Port 錯誤',
  AuthenticationFailed: '資料庫帳號或密碼錯誤',
  DatabaseDoesNotExist: '資料庫不存在',
  DatabaseAccessDenied: '帳號沒有此資料庫的存取權限',
  TlsConnectionError: '資料庫 TLS 連線失敗',
  TooManyConnections: '資料庫連線數已達上限',
  SocketTimeout: '資料庫連線逾時',
  DATABASE_INIT_FAILED: 'Prisma Client 初始化失敗',
  DATABASE_ERROR: '資料庫發生其他錯誤',
  EADDRINUSE: 'PORT 已被其他程式使用',
  EACCES: '沒有權限使用此 PORT',
  EADDRNOTAVAIL: '無法使用此位址',
  UNKNOWN: '未識別的錯誤，原始內容已隱藏',
} as const;

export type StartupErrorCode = keyof typeof STARTUP_ERRORS;

/** Prisma driver adapter 回報的連線錯誤（cause.kind）。 */
const DRIVER_KINDS = [
  'DatabaseNotReachable',
  'AuthenticationFailed',
  'DatabaseDoesNotExist',
  'DatabaseAccessDenied',
  'TlsConnectionError',
  'TooManyConnections',
  'SocketTimeout',
] as const satisfies readonly StartupErrorCode[];

/** Node.js 監聽 Port 失敗的錯誤代碼。 */
const LISTEN_CODES = [
  'EADDRINUSE',
  'EACCES',
  'EADDRNOTAVAIL',
] as const satisfies readonly StartupErrorCode[];

/** @nestjs/config 的 getOrThrow() 找不到 DATABASE_URL 時的完整訊息。 */
const DATABASE_URL_MISSING_MESSAGE =
  'Configuration key "DATABASE_URL" does not exist';

/**
 * 依錯誤的類別與代碼，從允許清單選出固定分類。
 *
 * 只做類別比對與字串完全相等的比對，回傳值一律取自允許清單，
 * 不會回傳錯誤物件中的任何文字。讀取屬性失敗或遇到異常物件時，回傳 UNKNOWN。
 */
export function classifyStartupError(error: unknown): StartupErrorCode {
  try {
    if (error instanceof PrismaClientKnownRequestError) {
      return classifyPrismaError(error);
    }
    if (error instanceof PrismaClientInitializationError) {
      return 'DATABASE_INIT_FAILED';
    }
    if (
      error instanceof TypeError &&
      Reflect.get(error, 'message') === DATABASE_URL_MISSING_MESSAGE
    ) {
      return 'DATABASE_URL_MISSING';
    }
    if (error instanceof Error && Reflect.get(error, 'syscall') === 'listen') {
      return pick(LISTEN_CODES, Reflect.get(error, 'code')) ?? 'UNKNOWN';
    }
  } catch {
    // 異常物件（例如 getter 或 Proxy 拋出錯誤）一律視為未識別
  }
  return 'UNKNOWN';
}

function classifyPrismaError(error: object): StartupErrorCode {
  const code: unknown = Reflect.get(error, 'code');
  if (code === 'ERR_INVALID_URL') {
    return 'ERR_INVALID_URL';
  }
  if (code === 'P2010') {
    const kind = readPath(error, ['meta', 'driverAdapterError', 'cause']);
    return pick(DRIVER_KINDS, readPath(kind, ['kind'])) ?? 'DATABASE_ERROR';
  }
  return 'DATABASE_ERROR';
}

/** 回傳清單中與 value 完全相等的項目；清單以外的值回傳 undefined。 */
function pick<T extends string>(
  allowed: readonly T[],
  value: unknown,
): T | undefined {
  return allowed.find((item) => item === value);
}

function readPath(source: unknown, keys: string[]): unknown {
  let current = source;
  for (const key of keys) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    current = Reflect.get(current, key);
  }
  return current;
}

/** 例如「EADDRINUSE：PORT 已被其他程式使用」。 */
export function formatStartupError(code: StartupErrorCode): string {
  return `${code}：${STARTUP_ERRORS[code]}`;
}
