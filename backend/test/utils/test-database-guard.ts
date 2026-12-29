import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import { Client } from 'pg';

/** 唯一核准的測試資料庫。任何一項不符都必須立即中止。 */
export const TEST_DATABASE = {
  hosts: ['127.0.0.1', 'localhost'],
  port: '5434',
  database: 'grandmaok_test',
  user: 'grandmaok_test',
  clusterName: 'grandmaok-test',
} as const;

const ENV_TEST_FILE = resolve(__dirname, '../../.env.test');
const CONNECT_TIMEOUT_MS = 5000;

/** 訊息只描述不符合的項目，不包含連線字串或密碼。 */
export class TestDatabaseGuardError extends Error {
  constructor(reason: string) {
    super(`[測試資料庫防呆] 已中止：${reason}`);
    this.name = 'TestDatabaseGuardError';
  }
}

/**
 * 取得 DATABASE_URL_TEST：系統環境變數優先，其次為 backend/.env.test。
 * 只讀取這一個變數，絕不回退至 DATABASE_URL 或 backend/.env。
 */
export function readTestDatabaseUrl(
  env: NodeJS.ProcessEnv = process.env,
  envFile: string = ENV_TEST_FILE,
): string | undefined {
  if (env.DATABASE_URL_TEST !== undefined) {
    return env.DATABASE_URL_TEST;
  }
  return existsSync(envFile)
    ? parse(readFileSync(envFile)).DATABASE_URL_TEST
    : undefined;
}

/** 第一層：在建立任何連線之前驗證連線字串，通過後回傳原值。 */
export function validateTestDatabaseUrl(value: string | undefined): string {
  if (!value?.trim()) {
    throw new TestDatabaseGuardError(
      '缺少 DATABASE_URL_TEST。請依 backend/.env.test.example 建立 backend/.env.test',
    );
  }
  // URL 解析會自動移除換行與 Tab，因此必須先拒絕，避免驗證結果與實際連線不同
  if (/[\s\p{Cc}]/u.test(value)) {
    throw new TestDatabaseGuardError('連線字串含有空白或控制字元');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TestDatabaseGuardError('DATABASE_URL_TEST 不是有效的 URL');
  }

  if (!['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new TestDatabaseGuardError('必須使用 PostgreSQL 協定');
  }
  if (!(TEST_DATABASE.hosts as readonly string[]).includes(url.hostname)) {
    throw new TestDatabaseGuardError('Host 不是核准的本機測試位址');
  }
  if (url.port !== TEST_DATABASE.port) {
    throw new TestDatabaseGuardError(`Port 必須為 ${TEST_DATABASE.port}`);
  }
  if (url.pathname !== `/${TEST_DATABASE.database}`) {
    throw new TestDatabaseGuardError(
      `資料庫名稱必須為 ${TEST_DATABASE.database}`,
    );
  }
  if (url.username !== TEST_DATABASE.user) {
    throw new TestDatabaseGuardError(`帳號必須為 ${TEST_DATABASE.user}`);
  }
  if (!url.password) {
    throw new TestDatabaseGuardError('連線字串缺少密碼');
  }
  // host、port、dbname、options 等參數可能覆蓋連線目標，因此一律不接受
  if (value.includes('?') || value.includes('#')) {
    throw new TestDatabaseGuardError('連線字串不可附加任何參數');
  }

  return value;
}

/** 第二層：向伺服器確認實際的資料庫身分。 */
export async function verifyServerIdentity(
  client: Pick<Client, 'query'>,
): Promise<void> {
  const { rows } = await client.query<{
    database: string;
    user: string;
    cluster: string;
  }>(
    `SELECT current_database() AS "database", current_user AS "user",
            current_setting('cluster_name') AS "cluster"`,
  );
  const actual = rows[0];

  if (actual?.database !== TEST_DATABASE.database) {
    throw new TestDatabaseGuardError('伺服器回報的資料庫名稱不符');
  }
  if (actual.user !== TEST_DATABASE.user) {
    throw new TestDatabaseGuardError('伺服器回報的帳號不符');
  }
  if (actual.cluster !== TEST_DATABASE.clusterName) {
    throw new TestDatabaseGuardError('伺服器標記 cluster_name 不符');
  }
}

/**
 * 依序執行兩層驗證，並回傳已驗證的連線。呼叫端必須負責關閉連線。
 * 需要異動測試資料庫的工具都應使用此連線，確保驗證與操作是同一個目標。
 */
export async function connectVerifiedTestDatabase(
  value: string | undefined = readTestDatabaseUrl(),
  createClient: (url: string) => Client = (url) =>
    new Client({
      connectionString: url,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    }),
): Promise<{ client: Client; url: string }> {
  const url = validateTestDatabaseUrl(value);
  const client = createClient(url);

  try {
    await client.connect();
  } catch (error) {
    throw new TestDatabaseGuardError(describeConnectionError(error));
  }

  try {
    await verifyServerIdentity(client);
  } catch (error) {
    await client.end();
    throw error;
  }
  return { client, url };
}

function describeConnectionError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  switch (code) {
    case 'ECONNREFUSED':
      return '測試資料庫未啟動，請先執行 npm run test:db:up';
    case '28P01':
      return '測試資料庫認證失敗，請確認 backend/.env.test 的兩處密碼一致';
    case '3D000':
      return `測試資料庫 ${TEST_DATABASE.database} 不存在`;
    default:
      return `無法連線測試資料庫（${code ?? '連線逾時或中斷'}）`;
  }
}
