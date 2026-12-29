import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { verifyServerIdentity } from './test-database-guard';

/** 每次測試執行使用一個，用來產生可確認歸屬的測試帳號。 */
export class TestRun {
  readonly id = randomUUID();
  private sequence = 0;

  createAccount(): string {
    this.sequence += 1;
    return `e2e-${this.id}-${this.sequence}@example.test`;
  }

  owns(account: string): boolean {
    return (
      account.startsWith(`e2e-${this.id}-`) && account.endsWith('@example.test')
    );
  }
}

/**
 * 只刪除指定 ID 的會員，以及這些會員的角色授權與稽核紀錄。
 *
 * - 每次都重新驗證資料庫身分。
 * - 每個會員都必須存在，且帳號含有本次測試的識別碼，否則不刪除任何資料。
 * - 全部在同一個 Transaction 執行。若其他資料仍參照這些會員，外鍵會拒絕刪除，
 *   此時全部復原並拋出錯誤，不會擴大清除範圍。
 */
export async function cleanupMembers(
  client: Pick<Client, 'query'>,
  run: TestRun,
  memberIds: readonly string[],
): Promise<void> {
  const ids = [...new Set(memberIds)];
  if (ids.length === 0) {
    return;
  }

  await verifyServerIdentity(client);
  await client.query('BEGIN');
  try {
    const { rows } = await client.query<{ account: string }>(
      'SELECT account FROM members WHERE member_id = ANY($1::uuid[]) FOR UPDATE',
      [ids],
    );
    if (rows.length !== ids.length) {
      throw new Error('清理中止：部分會員不存在');
    }
    if (!rows.every((row) => run.owns(row.account))) {
      throw new Error('清理中止：包含不屬於本次測試的會員');
    }

    await client.query(
      'DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])',
      [ids],
    );
    await client.query(
      'DELETE FROM role_grants WHERE member_id = ANY($1::uuid[])',
      [ids],
    );
    await client.query(
      'DELETE FROM members WHERE member_id = ANY($1::uuid[])',
      [ids],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
