import { spawnSync } from 'node:child_process';
import { Client } from 'pg';
import {
  deployMigrationsBefore,
  deployToTestDatabase,
  deployWithoutReadinessCheck,
  readMigrationDiff,
  readMigrationStatus,
  resolveRolledBack,
} from './migrate-test-db';
import { VerifiedTestSession } from './verified-session';

jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));
jest.mock('pg', () => ({
  ...jest.requireActual<object>('pg'),
  Client: jest.fn(),
}));

/**
 * CR-018：Migration 只能對已驗證的 Session 執行。
 * pg 與 Prisma CLI 都以替身取代，不會連線任何資料庫。
 */
const MIGRATION = '20270101155358_add_member_account_normalization_check';
const TEST_URL =
  'postgresql://grandmaok_test:unit-test-secret@127.0.0.1:5434/grandmaok_test';
const DEV_URL =
  'postgresql://grandmaok:unit-test-secret@127.0.0.1:5433/grandmaok';
const TEST_TARGET =
  'Datasource "db": PostgreSQL database "grandmaok_test", schema "public" at "127.0.0.1:5434"';
const DEV_TARGET =
  'Datasource "db": PostgreSQL database "grandmaok", schema "public" at "127.0.0.1:5433"';

/** 模擬的伺服器狀態，可在測試途中改變。 */
let server: {
  identity: { database: string; user: string; cluster: string };
  locked: boolean;
  tables: number;
  connected: boolean;
};
let cliTarget: string;
let emitError: () => void;

const clientMock = Client as unknown as jest.Mock;
const spawnMock = spawnSync as unknown as jest.Mock<
  object,
  [string, string[], { env: NodeJS.ProcessEnv }]
>;

beforeEach(() => {
  server = {
    identity: {
      database: 'grandmaok_test',
      user: 'grandmaok_test',
      cluster: 'grandmaok-test',
    },
    locked: false,
    tables: 0,
    connected: true,
  };
  cliTarget = TEST_TARGET;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);

  clientMock.mockReset().mockImplementation(() => ({
    connect: () => Promise.resolve(),
    end: () => {
      server.connected = false;
      return Promise.resolve();
    },
    on: (_event: string, listener: () => void) => (emitError = listener),
    query: (sql: string) => {
      if (!server.connected) {
        return Promise.reject(new Error('Client was closed'));
      }
      const reply = (row?: object) =>
        Promise.resolve({ rows: row ? [row] : [] });
      if (sql.includes('cluster_name')) return reply(server.identity);
      if (sql.includes('pg_try_advisory_lock')) {
        server.locked = true;
        return reply({ locked: true });
      }
      if (sql.includes('pg_locks')) return reply({ held: server.locked });
      if (sql.includes('AS count')) return reply({ count: server.tables });
      if (sql.includes('to_regclass')) return reply({ found: false });
      return reply();
    },
  }));
  spawnMock.mockReset().mockImplementation(() => ({
    status: 0,
    stdout: cliTarget,
    stderr: '',
  }));
});

afterEach(() => jest.restoreAllMocks());

/** 已啟動的 Prisma 指令，例如 status、deploy。 */
const startedCommands = () => spawnMock.mock.calls.map(([, args]) => args[2]);

async function openReady(): Promise<VerifiedTestSession> {
  const session = await VerifiedTestSession.open(TEST_URL);
  await session.acquireLock();
  await session.claimEmptyDatabase();
  return session;
}

const operations: [
  string,
  (session: VerifiedTestSession) => Promise<unknown>,
][] = [
  ['status', readMigrationStatus],
  ['diff', readMigrationDiff],
  ['deploy', deployToTestDatabase],
  ['deploy without readiness check', deployWithoutReadinessCheck],
  ['deploy of older migrations', (s) => deployMigrationsBefore(s, MIGRATION)],
  ['resolve', (s) => resolveRolledBack(s, MIGRATION)],
];
/** 需要事先持有執行鎖的操作；deployToTestDatabase 會自行取得鎖。 */
const mutations = operations.slice(3);

describe('VerifiedTestSession', () => {
  it.each([
    ['development database', DEV_URL, 'Port'],
    ['port', TEST_URL.replace('5434', '5433'), 'Port'],
    ['database', TEST_URL.replace(/_test$/, ''), '資料庫名稱'],
    ['user', TEST_URL.replace('_test:', ':'), '帳號'],
    ['host', TEST_URL.replace('127.0.0.1', '10.0.0.5'), 'Host'],
    ['parameter', `${TEST_URL}?port=5433`, '參數'],
  ])('should reject a wrong %s before connecting', async (_n, url, reason) => {
    await expect(VerifiedTestSession.open(url)).rejects.toThrow(reason);
    expect(clientMock).not.toHaveBeenCalled();
  });

  it.each([
    ['database', '資料庫名稱'],
    ['user', '帳號'],
    ['cluster', 'cluster_name'],
  ])('should reject a server with a wrong %s', async (key, reason) => {
    server.identity = { ...server.identity, [key]: 'grandmaok' };

    await expect(VerifiedTestSession.open(TEST_URL)).rejects.toThrow(reason);
    expect(server.connected).toBe(false);
  });

  it('should bind the client and the URL to the same address', async () => {
    const session = await VerifiedTestSession.open(
      TEST_URL.replace('127.0.0.1', 'localhost'),
    );

    expect(session.url).toBe(TEST_URL);
    expect(clientMock).toHaveBeenCalledWith(
      expect.objectContaining({ connectionString: TEST_URL }),
    );
  });

  it('should not allow replacing the URL or the client', async () => {
    const session = await VerifiedTestSession.open(TEST_URL);

    for (const key of ['url', 'client']) {
      expect(() => Object.assign(session, { [key]: DEV_URL })).toThrow(
        TypeError,
      );
      expect(() =>
        Object.defineProperty(session, key, { value: DEV_URL }),
      ).toThrow(TypeError);
    }
    expect(session.url).toBe(TEST_URL);
  });

  it('should not be constructed without open()', () => {
    expect(
      () => new VerifiedTestSession(Symbol(), {} as Client, DEV_URL),
    ).toThrow('VerifiedTestSession.open()');
  });

  it('should not be marked as disposable unless the database is empty', async () => {
    const session = await VerifiedTestSession.open(TEST_URL);
    await expect(session.claimEmptyDatabase()).rejects.toThrow('執行鎖');

    await session.acquireLock();
    server.tables = 1;
    await expect(session.claimEmptyDatabase()).rejects.toThrow('不是空白的');
    expect(() => session.assertDisposable()).toThrow('可拋棄');
  });
});

describe.each(operations)('Migration runner: %s', (name, run) => {
  const execute = async (session: unknown) =>
    run(session as VerifiedTestSession);

  it('should reject anything that is not a verified session', async () => {
    const session = await openReady();
    const forged = [
      // 已驗證的測試連線搭配開發資料庫 URL
      { client: session.client, url: DEV_URL },
      Object.create(session, { url: { value: DEV_URL } }) as unknown,
      Object.assign(Object.create(VerifiedTestSession.prototype) as object, {}),
      new Proxy(session, {}),
      session.client,
      DEV_URL,
      TEST_URL,
      undefined,
      null,
    ];

    for (const value of forged) {
      await expect(execute(value)).rejects.toThrow(
        '必須使用已驗證的測試資料庫 Session',
      );
    }
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('should reject a closed session', async () => {
    const session = await openReady();
    await session.close();

    await expect(execute(session)).rejects.toThrow('已關閉或中斷');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('should reject a session whose connection was lost', async () => {
    const closedByCaller = await openReady();
    await closedByCaller.client.end();
    await expect(execute(closedByCaller)).rejects.toThrow('已關閉或中斷');

    server.connected = true;
    const interrupted = await openReady();
    emitError();
    await expect(execute(interrupted)).rejects.toThrow('已關閉或中斷');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('should reject when the server identity changes', async () => {
    const session = await openReady();
    server.identity.cluster = '';

    await expect(execute(session)).rejects.toThrow('cluster_name');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('should stop after status when Prisma reports another target', async () => {
    const session = await openReady();
    cliTarget = DEV_TARGET;

    await expect(execute(session)).rejects.toThrow('連線目標');
    expect(startedCommands()).toEqual(['status']);
  });

  it('should only pass the session URL and a controlled config', async () => {
    process.env.DATABASE_URL = DEV_URL;
    process.env.DOTENV_CONFIG_PATH = '.env';
    const session = await openReady();
    try {
      await execute(session);
    } finally {
      delete process.env.DATABASE_URL;
      delete process.env.DOTENV_CONFIG_PATH;
    }

    expect(startedCommands()[0]).toBe('status');
    for (const [, args, { env }] of spawnMock.mock.calls) {
      expect(env.DATABASE_URL).toBe(TEST_URL);
      expect(env).not.toHaveProperty('DOTENV_CONFIG_PATH');
      expect(args.filter((arg) => arg === '--config')).toHaveLength(1);
      expect(args.at(-1)).toMatch(
        name === 'deploy of older migrations'
          ? /grandmaok-migrations-\w+[\\/]prisma\.config\.js$/
          : /backend[\\/]prisma7\.config\.ts$/,
      );
    }
  });
});

describe.each(mutations)('Migration runner: %s', (_name, run) => {
  it('should reject without the run lock', async () => {
    const session = await openReady();
    server.locked = false;

    await expect(run(session)).rejects.toThrow('沒有持有測試資料庫執行鎖');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('should not mutate when the lock is lost while checking the target', async () => {
    const session = await openReady();
    spawnMock.mockImplementation(() => {
      server.locked = false;
      return { status: 0, stdout: TEST_TARGET, stderr: '' };
    });

    await expect(run(session)).rejects.toThrow('沒有持有測試資料庫執行鎖');
    expect(startedCommands()).toEqual(['status']);
  });

  it('should reject a database that did not start empty', async () => {
    const session = await VerifiedTestSession.open(TEST_URL);
    await session.acquireLock();

    await expect(run(session)).rejects.toThrow('可拋棄');
    expect(spawnMock).not.toHaveBeenCalled();
  });
});

it.each([
  '--applied',
  './20270101155358_add_member_account_normalization_check',
  '../20270101155358_add_member_account_normalization_check',
  '20990101000000_unknown',
  '',
])('should reject %p as a migration name', async (name) => {
  const session = await openReady();

  await expect(resolveRolledBack(session, name)).rejects.toThrow(
    '不是專案內的 Migration',
  );
  await expect(deployMigrationsBefore(session, name)).rejects.toThrow(
    '不是專案內的 Migration',
  );
  expect(spawnMock).not.toHaveBeenCalled();
});
