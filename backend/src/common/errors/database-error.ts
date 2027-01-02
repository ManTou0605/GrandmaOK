import { PrismaClientKnownRequestError } from '@prisma/client/runtime/client';
import { DRIVER_KINDS, pick, readPath } from '../../startup-error';

/** 執行期間錯誤的固定分類，只供日誌使用。 */
export type FailureReason =
  | 'DATABASE_UNAVAILABLE'
  | 'DATABASE_CONSTRAINT'
  | 'DATABASE_ERROR'
  | 'UNEXPECTED';

/** Prisma 7 driver adapter 的錯誤原因位置，不是舊版的 meta.target。 */
const CAUSE = ['meta', 'driverAdapterError', 'cause'];

/**
 * 無法連線、連線中斷、等不到連線或 Transaction 逾時。
 * 這些情況的 Transaction 都不會完成提交。
 */
const UNAVAILABLE_CODES = [
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
  'P2028',
];

/** PostgreSQL 完整性約束（Class 23）：NOT NULL、外鍵、Unique、CHECK。 */
const CONSTRAINT_SQLSTATES = ['23502', '23503', '23505', '23514'];

/** 連線在執行期間中斷時，pg 會直接拋出沒有代碼的錯誤。只接受完全相等的訊息。 */
const PG_DISCONNECTED_MESSAGES = [
  'Connection terminated unexpectedly',
  'Connection terminated',
  'Client has encountered a connection error and is not queryable',
];

/** 是否為指定唯一索引的衝突。缺少索引名稱時回傳 false，不推測原因。 */
export function isUniqueViolation(error: unknown, index: string): boolean {
  try {
    return (
      error instanceof PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      readPath(error, [...CAUSE, 'constraint', 'index']) === index
    );
  } catch {
    return false;
  }
}

/** 只做類別比對與完全相等的比對，不會回傳錯誤物件中的任何文字。 */
export function classifyFailure(error: unknown): FailureReason {
  try {
    if (error instanceof PrismaClientKnownRequestError) {
      const code: unknown = Reflect.get(error, 'code');
      const cause = readPath(error, CAUSE);
      if (
        pick(UNAVAILABLE_CODES, code) ||
        pick(DRIVER_KINDS, readPath(cause, ['kind']))
      ) {
        return 'DATABASE_UNAVAILABLE';
      }
      return pick(CONSTRAINT_SQLSTATES, readPath(cause, ['originalCode']))
        ? 'DATABASE_CONSTRAINT'
        : 'DATABASE_ERROR';
    }
    if (
      error instanceof Error &&
      pick(PG_DISCONNECTED_MESSAGES, Reflect.get(error, 'message'))
    ) {
      return 'DATABASE_UNAVAILABLE';
    }
  } catch {
    // 異常物件（例如 getter 或 Proxy 拋出錯誤）一律視為未預期
  }
  return 'UNEXPECTED';
}
