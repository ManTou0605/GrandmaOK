import type { Client } from 'pg';
import { cleanupTestData, TestRun, type TestDataIds } from './db-cleaner';

export interface MemberRow {
  member_id: string;
  account: string;
  password_hash: string;
  name: string;
  status: string;
  created_at: Date;
}

export interface GrantRow {
  grant_id: string;
  member_id: string;
  role: string;
  status: string;
  granted_at: Date;
  revoked_at: Date | null;
}

export interface LogRow {
  log_id: string;
  actor_id: string;
  grant_id: string | null;
  application_id: string | null;
  action: string;
  reason: string | null;
  created_at: Date;
}

export interface Registration {
  members: MemberRow[];
  grants: GrantRow[];
  logs: LogRow[];
}

/** 產生測試帳號、查詢註冊結果，並依 CR-015 精確清理透過 API 建立的資料。 */
export class RegistrationData {
  private readonly run = new TestRun();
  private accounts: string[] = [];

  /** client 必須是 connectVerifiedTestDatabase() 回傳的連線。 */
  constructor(private readonly client: Client) {}

  createAccount(): string {
    const account = this.run.createAccount();
    this.accounts.push(account);
    return account;
  }

  /** 三張表的總筆數。E2E 依序執行，因此可以確認沒有任何殘留資料。 */
  async countAll(): Promise<number[]> {
    const { rows } = await this.client.query<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM members) AS members,
              (SELECT count(*)::int FROM role_grants) AS grants,
              (SELECT count(*)::int FROM audit_logs) AS logs`,
    );
    return [rows[0].members, rows[0].grants, rows[0].logs];
  }

  async find(account: string): Promise<Registration> {
    const { rows: members } = await this.client.query<MemberRow>(
      'SELECT * FROM members WHERE account = $1',
      [account],
    );
    const memberIds = members.map((row) => row.member_id);
    const { rows: grants } = await this.client.query<GrantRow>(
      `SELECT g.*, r.code AS role FROM role_grants g
       JOIN roles r USING (role_id) WHERE g.member_id = ANY($1::uuid[])`,
      [memberIds],
    );
    const { rows: logs } = await this.client.query<LogRow>(
      `SELECT * FROM audit_logs
       WHERE actor_id = ANY($1::uuid[]) OR grant_id = ANY($2::uuid[])`,
      [memberIds, grants.map((row) => row.grant_id)],
    );
    return { members, grants, logs };
  }

  /**
   * API 只回傳 member_id，因此先確認每個帳號恰有一筆授權與一筆稽核，且內容就是註冊寫入的資料，
   * 才登記這三個 ID 並刪除。不符合時拋出錯誤，不刪除任何資料。
   */
  async cleanup(): Promise<TestDataIds> {
    const memberIds: string[] = [];
    const grantIds: string[] = [];
    const logIds: string[] = [];
    for (const account of this.accounts) {
      const { members, grants, logs } = await this.find(account);
      if (members.length === 0) {
        continue;
      }
      const [grant] = grants;
      const [log] = logs;
      if (
        grants.length !== 1 ||
        logs.length !== 1 ||
        grant.role !== 'PLAYER' ||
        log.actor_id !== members[0].member_id ||
        log.grant_id !== grant.grant_id ||
        log.action !== 'GRANT_DEFAULT_PLAYER'
      ) {
        throw new Error('清理中止：註冊資料的筆數或內容不符合預期');
      }
      memberIds.push(members[0].member_id);
      grantIds.push(grant.grant_id);
      logIds.push(log.log_id);
    }
    const ids = { memberIds, grantIds, logIds };
    this.run.register(ids);
    await cleanupTestData(this.client, this.run, ids);
    this.accounts = [];
    return ids;
  }
}
