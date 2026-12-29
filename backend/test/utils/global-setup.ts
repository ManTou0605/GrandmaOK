import type { Client } from 'pg';
import { connectVerifiedTestDatabase } from './test-database-guard';
import { acquireTestRunLock } from './test-run-lock';

export const testRun: { client?: Client } = {};

/** 整次 E2E 執行一次：驗證失敗時 Jest 直接中止，不會載入任何測試檔。 */
export default async function globalSetup(): Promise<void> {
  const { client } = await connectVerifiedTestDatabase();
  try {
    await acquireTestRunLock(client);
  } catch (error) {
    await client.end();
    throw error;
  }
  testRun.client = client;
}
