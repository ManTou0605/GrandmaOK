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

/** 直接查詢 PostgreSQL，確認「這條連線」此刻持有鎖，不使用程式自己的紀錄。 */
export async function holdsTestRunLock(
  client: Pick<Client, 'query'>,
): Promise<boolean> {
  // 單一 bigint 的鎖：classid 為高 32 位元、objid 為低 32 位元、objsubid 為 1
  const { rows } = await client.query<{ held: boolean }>(
    `SELECT EXISTS (
       SELECT FROM pg_catalog.pg_locks
       WHERE locktype = 'advisory' AND granted AND mode = 'ExclusiveLock'
         AND pid = pg_backend_pid()
         AND database = (SELECT oid FROM pg_catalog.pg_database
                         WHERE datname = current_database())
         AND classid = 0 AND objid = $1 AND objsubid = 1
     ) AS held`,
    [LOCK_KEY],
  );
  return rows[0]?.held === true;
}
