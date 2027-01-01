import type { Client } from 'pg';
import {
  connectVerifiedTestDatabase,
  TEST_DATABASE,
  TestDatabaseGuardError,
  validateTestDatabaseUrl,
  readTestDatabaseUrl,
  verifyServerIdentity,
} from './test-database-guard';
import { acquireTestRunLock, holdsTestRunLock } from './test-run-lock';

/** 只有本模組持有，其他程式無法自行建立 Session。 */
const CONSTRUCTION_KEY = Symbol('VerifiedTestSession');

/**
 * 已驗證的測試資料庫 Session：同一次驗證建立的連線與 URL，兩者無法拆開或替換。
 *
 * 保護都在執行期生效，不依賴 TypeScript 型別：
 * - 只能由 open() 建立；URL 存在 JavaScript 私有欄位，物件本身已凍結。
 * - 仿造的物件沒有私有欄位，會被 requireVerifiedSession() 拒絕。
 * - 每次操作前都重新詢問伺服器，不使用先前記錄的結果。
 */
export class VerifiedTestSession {
  readonly #client: Client;
  readonly #url: string;
  #closed = false;
  #disposable = false;

  constructor(key: symbol, client: Client, url: string) {
    if (key !== CONSTRUCTION_KEY) {
      throw new TestDatabaseGuardError(
        '只能以 VerifiedTestSession.open() 建立測試資料庫 Session',
      );
    }
    this.#client = client;
    this.#url = url;
    // 連線中斷時 pg 會發出 error 事件；沒有監聽會讓整個程序結束
    client.on('error', () => {
      this.#closed = true;
    });
    Object.freeze(this);
  }

  /** 驗證 URL、建立連線並驗證伺服器身分。這是唯一的建立方式。 */
  static async open(
    value: string | undefined = readTestDatabaseUrl(),
  ): Promise<VerifiedTestSession> {
    const target = new URL(validateTestDatabaseUrl(value));
    // localhost 可能被 pg 與 Prisma 解析為不同位址，因此固定為 compose.test.yaml 綁定的位址
    target.hostname = TEST_DATABASE.hosts[0];
    const { client, url } = await connectVerifiedTestDatabase(target.href);
    return new VerifiedTestSession(CONSTRUCTION_KEY, client, url);
  }

  static isVerified(value: unknown): value is VerifiedTestSession {
    return typeof value === 'object' && value !== null && #url in value;
  }

  get client(): Client {
    return this.#client;
  }

  get url(): string {
    return this.#url;
  }

  /** 確認連線仍可使用，且伺服器仍是核准的測試資料庫。 */
  async assertActive(): Promise<void> {
    if (this.#closed) {
      throw new TestDatabaseGuardError('測試資料庫 Session 已關閉或中斷');
    }
    try {
      await verifyServerIdentity(this.#client);
    } catch (error) {
      if (error instanceof TestDatabaseGuardError) {
        throw error;
      }
      throw new TestDatabaseGuardError('測試資料庫 Session 已關閉或中斷');
    }
  }

  async acquireLock(): Promise<void> {
    await this.assertActive();
    // Advisory Lock 可重複取得並累計次數，已持有時不再取得，避免釋放一次後仍持有
    if (!(await holdsTestRunLock(this.#client))) {
      await acquireTestRunLock(this.#client);
    }
  }

  /** 異動資料庫前必須通過：Session 有效，且這條連線此刻確實持有執行鎖。 */
  async assertCanMutate(): Promise<void> {
    await this.assertActive();
    if (!(await holdsTestRunLock(this.#client))) {
      throw new TestDatabaseGuardError('這個 Session 沒有持有測試資料庫執行鎖');
    }
  }

  /**
   * 確認資料庫完全空白，並標記為可拋棄。故障測試的特例只開放給這種 Session。
   * 標記只屬於這個 Session，無法由外部設定。
   */
  async claimEmptyDatabase(): Promise<void> {
    await this.assertCanMutate();
    const { rows } = await this.#client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_catalog.pg_class
       WHERE relnamespace = 'public'::regnamespace`,
    );
    if (rows[0]?.count !== 0) {
      throw new TestDatabaseGuardError(
        '測試資料庫不是空白的。請先執行 npm run test:db:down 與 npm run test:db:up',
      );
    }
    this.#disposable = true;
  }

  assertDisposable(): void {
    if (!this.#disposable) {
      throw new TestDatabaseGuardError(
        '此操作只能在由空白開始的可拋棄測試資料庫執行',
      );
    }
  }

  /** 關閉連線，同時釋放執行鎖。可重複呼叫。 */
  async close(): Promise<void> {
    if (!this.#closed) {
      this.#closed = true;
      await this.#client.end();
    }
  }
}

/** 拒絕 open() 以外方式取得的物件，包含只有相同屬性的仿造物件。 */
export function requireVerifiedSession(value: unknown): VerifiedTestSession {
  if (!VerifiedTestSession.isVerified(value)) {
    throw new TestDatabaseGuardError('必須使用已驗證的測試資料庫 Session');
  }
  return value;
}
