import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import {
  connectVerifiedTestDatabase,
  readTestDatabaseUrl,
  TestDatabaseGuardError,
  validateTestDatabaseUrl,
  verifyServerIdentity,
} from './test-database-guard';

const PASSWORD = 'unit-test-secret';
const VALID_URL = `postgresql://grandmaok_test:${PASSWORD}@127.0.0.1:5434/grandmaok_test`;
const DEV_URL = `postgresql://grandmaok:${PASSWORD}@localhost:5433/grandmaok`;

const IDENTITY = {
  database: 'grandmaok_test',
  user: 'grandmaok_test',
  cluster: 'grandmaok-test',
};

function createFakeClient(identity: Partial<typeof IDENTITY> = {}) {
  const connect = jest.fn(() => Promise.resolve());
  const end = jest.fn(() => Promise.resolve());
  const query = jest.fn(() =>
    Promise.resolve({ rows: [{ ...IDENTITY, ...identity }] }),
  );
  return { connect, end, query, client: { connect, end, query } };
}

describe('readTestDatabaseUrl', () => {
  let directory: string;
  let envFile: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'grandmaok-guard-'));
    envFile = join(directory, '.env.test');
  });

  afterEach(() => rmSync(directory, { recursive: true }));

  it('should never fall back to DATABASE_URL', () => {
    writeFileSync(envFile, `DATABASE_URL="${DEV_URL}"\n`);

    expect(readTestDatabaseUrl({ DATABASE_URL: DEV_URL }, envFile)).toBe(
      undefined,
    );
    expect(
      readTestDatabaseUrl({ DATABASE_URL: DEV_URL }, join(directory, 'none')),
    ).toBe(undefined);
  });

  it('should read DATABASE_URL_TEST from the test env file', () => {
    writeFileSync(envFile, `DATABASE_URL_TEST="${VALID_URL}"\n`);

    expect(readTestDatabaseUrl({}, envFile)).toBe(VALID_URL);
  });

  it('should prefer the environment, even when it is empty', () => {
    writeFileSync(envFile, `DATABASE_URL_TEST="${VALID_URL}"\n`);

    expect(readTestDatabaseUrl({ DATABASE_URL_TEST: '' }, envFile)).toBe('');
  });
});

describe('validateTestDatabaseUrl', () => {
  it.each([
    VALID_URL,
    VALID_URL.replace('127.0.0.1', 'localhost'),
    VALID_URL.replace('postgresql:', 'postgres:'),
  ])('should accept the approved test database', (url) => {
    expect(validateTestDatabaseUrl(url)).toBe(url);
  });

  it.each<[string, string | undefined, string]>([
    ['G1 missing', undefined, '缺少 DATABASE_URL_TEST'],
    ['G1 empty', '', '缺少 DATABASE_URL_TEST'],
    ['G1 blank', '   ', '缺少 DATABASE_URL_TEST'],
    ['G1 invalid URL', 'not-a-url', '不是有效的 URL'],
    ['G1 protocol', VALID_URL.replace('postgresql:', 'mysql:'), '協定'],
    ['G2 development database', DEV_URL, 'Port'],
    ['G2 port 5433', VALID_URL.replace('5434', '5433'), 'Port'],
    ['G2 database grandmaok', VALID_URL.replace(/_test$/, ''), '資料庫名稱'],
    ['G2 user grandmaok', VALID_URL.replace('_test:', ':'), '帳號'],
    ['G4 remote host', VALID_URL.replace('127.0.0.1', '10.0.0.5'), 'Host'],
    [
      'G4 host with approved prefix',
      VALID_URL.replace('127.0.0.1', '127.0.0.1.example.com'),
      'Host',
    ],
    [
      'G4 multiple hosts',
      VALID_URL.replace('127.0.0.1:5434', '127.0.0.1:5434,10.0.0.5:5434'),
      '不是有效的 URL',
    ],
    ['G4 default port', VALID_URL.replace(':5434', ''), 'Port'],
    ['G4 similar database', `${VALID_URL}_old`, '資料庫名稱'],
    ['G4 other user', VALID_URL.replace('grandmaok_test:', 'root:'), '帳號'],
    ['G4 no password', VALID_URL.replace(`:${PASSWORD}`, ''), '密碼'],
    ['G4 host override', `${VALID_URL}?host=10.0.0.5`, '參數'],
    ['G4 port override', `${VALID_URL}?port=5433`, '參數'],
    ['G4 database override', `${VALID_URL}?dbname=grandmaok`, '參數'],
    ['G4 user override', `${VALID_URL}?user=grandmaok`, '參數'],
    ['G4 options override', `${VALID_URL}?options=-csearch_path%3Dx`, '參數'],
    ['G4 fragment', `${VALID_URL}#x`, '參數'],
    ['G4 newline', VALID_URL.replace('5434', '54\n34'), '空白或控制字元'],
    ['G4 surrounding space', ` ${VALID_URL}`, '空白或控制字元'],
  ])('should reject %s', (_name, url, reason) => {
    expect(() => validateTestDatabaseUrl(url)).toThrow(TestDatabaseGuardError);
    expect(() => validateTestDatabaseUrl(url)).toThrow(reason);
  });

  it('should not expose the password in the error message', () => {
    expect(() => validateTestDatabaseUrl(DEV_URL)).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining(PASSWORD) as string,
      }) as Error,
    );
  });
});

describe('verifyServerIdentity', () => {
  it('should accept the approved server', async () => {
    const { client } = createFakeClient();

    await expect(
      verifyServerIdentity(client as unknown as Client),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['database', '資料庫名稱'],
    ['user', '帳號'],
    ['cluster', 'cluster_name'],
  ])('G4 should reject a different %s', async (key, reason) => {
    const { client } = createFakeClient({ [key]: 'grandmaok' });

    await expect(
      verifyServerIdentity(client as unknown as Client),
    ).rejects.toThrow(reason);
  });
});

describe('connectVerifiedTestDatabase', () => {
  it('should not create a client when the URL is rejected', async () => {
    const createClient = jest.fn();

    await expect(
      connectVerifiedTestDatabase(DEV_URL, createClient),
    ).rejects.toThrow(TestDatabaseGuardError);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('should close the connection when the server is not approved', async () => {
    const { client, end } = createFakeClient({ cluster: '' });

    await expect(
      connectVerifiedTestDatabase(VALID_URL, () => client as unknown as Client),
    ).rejects.toThrow('cluster_name');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ECONNREFUSED', '未啟動'],
    ['28P01', '認證失敗'],
    ['3D000', '不存在'],
    ['ETIMEDOUT', 'ETIMEDOUT'],
  ])('G3 should stop without fallback on %s', async (code, reason) => {
    const { client, connect, query } = createFakeClient();
    connect.mockRejectedValue(Object.assign(new Error(VALID_URL), { code }));
    const createClient = jest.fn(() => client as unknown as Client);

    const attempt = connectVerifiedTestDatabase(VALID_URL, createClient);

    await expect(attempt).rejects.toThrow(reason);
    await expect(attempt).rejects.not.toThrow(PASSWORD);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
  });
});
