import type { Client } from 'pg';
import { TestDatabaseGuardError } from './test-database-guard';

/** 任意固定值，只用來識別「正在使用測試資料庫」的鎖。 */
const LOCK_KEY = 5434;

/**
 * 確保同一時間只有一個程序使用測試資料庫。
 * 鎖屬於這條連線，連線關閉或程序中斷時，PostgreSQL 會自動釋放。
 */
export async function acquireTestRunLock(
  client: Pick<Client, 'query'>,
): Promise<void> {
  const { rows } = await client.query<{ locked: boolean }>(
    'SELECT pg_try_advisory_lock($1) AS locked',
    [LOCK_KEY],
  );
  if (!rows[0]?.locked) {
    throw new TestDatabaseGuardError('另一個測試程序正在使用測試資料庫');
  }
}
