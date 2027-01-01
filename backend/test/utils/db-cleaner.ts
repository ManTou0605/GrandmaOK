import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { verifyServerIdentity } from './test-database-guard';

/** 精確的測試資料 ID。未列出的資料一律不會刪除。 */
export interface TestDataIds {
  memberIds: readonly string[];
  grantIds: readonly string[];
  logIds: readonly string[];
}

/** 每次測試執行使用一個，用來產生測試帳號，並登記本次建立的資料。 */
export class TestRun {
  readonly id = randomUUID();
  private sequence = 0;
  private readonly memberIds = new Set<string>();
  private readonly grantIds = new Set<string>();
  private readonly logIds = new Set<string>();

  createAccount(): string {
    this.sequence += 1;
    return `e2e-${this.id}-${this.sequence}@example.test`;
  }

  owns(account: string): boolean {
    return (
      account.startsWith(`e2e-${this.id}-`) && account.endsWith('@example.test')
    );
  }

  /**
   * 登記本次測試建立的資料。只能登記 INSERT 回傳，或已逐筆確認是本次新增的 ID，
   * 不得將某個會員的所有關聯資料直接查詢後全部登記。
   */
  register(ids: Partial<TestDataIds>): void {
    ids.memberIds?.forEach((id) => this.memberIds.add(id));
    ids.grantIds?.forEach((id) => this.grantIds.add(id));
    ids.logIds?.forEach((id) => this.logIds.add(id));
  }

  hasRegistered(ids: TestDataIds): boolean {
    return (
      ids.memberIds.every((id) => this.memberIds.has(id)) &&
      ids.grantIds.every((id) => this.grantIds.has(id)) &&
      ids.logIds.every((id) => this.logIds.has(id))
    );
  }
}

/**
 * 只刪除清單中的會員、角色授權與稽核紀錄。
 *
 * - 每個 ID 都必須已由本次測試登記，否則不會執行任何 SQL。
 * - 身分驗證、歸屬確認與刪除，都在同一條連線的同一個 Transaction 執行。
 * - 會員帳號必須含有本次識別碼；授權必須屬於清單中的會員；
 *   稽核紀錄的操作者與授權也必須都在清單中。
 * - 若有未列入清單的資料仍參照這些資料，外鍵（ON DELETE RESTRICT）會拒絕刪除。
 * - 任何一步失敗就全部復原並拋出錯誤，不會擴大清除範圍。
 *
 * client 必須是 connectVerifiedTestDatabase() 回傳的連線，且不在其他 Transaction 中。
 */
export async function cleanupTestData(
  client: Client,
  run: TestRun,
  ids: TestDataIds,
): Promise<void> {
  const memberIds = [...new Set(ids.memberIds)];
  const grantIds = [...new Set(ids.grantIds)];
  const logIds = [...new Set(ids.logIds)];

  if (!run.hasRegistered({ memberIds, grantIds, logIds })) {
    throw new Error('清理中止：包含未由本次測試登記的資料');
  }

  await client.query('BEGIN');
  try {
    await verifyServerIdentity(client);

    // FOR UPDATE 鎖定資料列，確保確認歸屬後到刪除前，內容與參照都不會改變
    const members = await client.query<{ account: string }>(
      `SELECT account FROM public.members
       WHERE member_id = ANY($1::uuid[]) FOR UPDATE`,
      [memberIds],
    );
    const grants = await client.query<{ member_id: string }>(
      `SELECT member_id FROM public.role_grants
       WHERE grant_id = ANY($1::uuid[]) FOR UPDATE`,
      [grantIds],
    );
    const logs = await client.query<{
      actor_id: string;
      grant_id: string | null;
      application_id: string | null;
    }>(
      `SELECT actor_id, grant_id, application_id FROM public.audit_logs
       WHERE log_id = ANY($1::uuid[]) FOR UPDATE`,
      [logIds],
    );

    if (members.rows.length !== memberIds.length) {
      throw new Error('清理中止：部分會員不存在');
    }
    if (grants.rows.length !== grantIds.length) {
      throw new Error('清理中止：部分角色授權不存在');
    }
    if (logs.rows.length !== logIds.length) {
      throw new Error('清理中止：部分稽核紀錄不存在');
    }

    if (!members.rows.every((row) => run.owns(row.account))) {
      throw new Error('清理中止：包含不屬於本次測試的會員');
    }
    if (!grants.rows.every((row) => memberIds.includes(row.member_id))) {
      throw new Error('清理中止：包含不屬於本次測試的角色授權');
    }
    // 角色申請不在清理範圍，因此參照申請的稽核紀錄一律拒絕
    const ownsLog = (row: (typeof logs.rows)[number]) =>
      memberIds.includes(row.actor_id) &&
      (row.grant_id === null || grantIds.includes(row.grant_id)) &&
      row.application_id === null;
    if (!logs.rows.every(ownsLog)) {
      throw new Error('清理中止：包含不屬於本次測試的稽核紀錄');
    }

    await client.query(
      'DELETE FROM public.audit_logs WHERE log_id = ANY($1::uuid[])',
      [logIds],
    );
    await client.query(
      'DELETE FROM public.role_grants WHERE grant_id = ANY($1::uuid[])',
      [grantIds],
    );
    await client.query(
      'DELETE FROM public.members WHERE member_id = ANY($1::uuid[])',
      [memberIds],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
