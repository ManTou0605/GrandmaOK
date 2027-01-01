import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { type AddressInfo, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import request from 'supertest';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const BACKEND_DIR = join(__dirname, '..');
const NODE_MODULES = join(BACKEND_DIR, 'node_modules');
const TSC_CLI = join(NODE_MODULES, 'typescript/bin/tsc');
const TS_NODE_REGISTER = join(NODE_MODULES, 'ts-node/register/transpile-only');
const BROKEN_CLOSE_FILE = join(__dirname, 'fixtures/broken-close.ts');
const FAILURE = '後端啟動失敗：';

/** 以正式建置設定編譯，再用獨立程序執行 main.js，確認結束代碼與輸出。 */
describe('Bootstrap (e2e)', () => {
  let client: Client;
  let url: string;
  let buildDirectory: string;
  let directory: string;
  let sessionName: string;
  let child: ChildProcess | undefined;
  let output: string;

  beforeAll(async () => {
    ({ client, url } = await connectVerifiedTestDatabase());

    // 放在 node_modules 內才能載入套件，也不會覆蓋開發者的 dist
    const cache = join(NODE_MODULES, '.cache');
    mkdirSync(cache, { recursive: true });
    buildDirectory = mkdtempSync(join(cache, 'bootstrap-e2e-'));
    const build = spawnSync(
      process.execPath,
      [TSC_CLI, '-p', 'tsconfig.build.json', '--outDir', buildDirectory],
      { cwd: BACKEND_DIR, encoding: 'utf8' },
    );
    expect(build.stdout).toBe('');
    expect(build.status).toBe(0);
  }, 60_000);

  afterAll(async () => {
    rmSync(buildDirectory, { recursive: true });
    await client.end();
  });

  beforeEach(() => {
    // 在空目錄執行，ConfigModule 才不會讀取 backend/.env 而連線開發資料庫
    directory = mkdtempSync(join(tmpdir(), 'grandmaok-bootstrap-'));
    sessionName = `bootstrap-${randomUUID()}`;
    output = '';
  });

  afterEach(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await once(child, 'exit');
    }
    child = undefined;
    rmSync(directory, { recursive: true });
  });

  function start(
    databaseUrl: string | undefined,
    port: number,
    env: Record<string, string> = {},
  ): ChildProcess {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      TS_NODE_PROJECT: join(BACKEND_DIR, 'tsconfig.json'),
      NO_COLOR: '1',
      NODE_ENV: 'production',
      PGAPPNAME: sessionName,
      PORT: String(port),
      ...env,
    };
    delete childEnv.DATABASE_URL;
    if (databaseUrl !== undefined) {
      childEnv.DATABASE_URL = databaseUrl;
    }

    const preload = env.BROKEN_CLOSE
      ? ['-r', TS_NODE_REGISTER, '-r', BROKEN_CLOSE_FILE]
      : [];
    const started = spawn(
      process.execPath,
      [...preload, join(buildDirectory, 'main.js')],
      { cwd: directory, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const append = (chunk: Buffer) => {
      output += chunk.toString();
    };
    started.stdout.on('data', append);
    started.stderr.on('data', append);
    child = started;
    return started;
  }

  /** 等待程序自行結束；沒有結束時由 Jest 的時限判定失敗。 */
  async function waitForExit(process: ChildProcess): Promise<unknown> {
    const [code] = (await once(process, 'close')) as unknown[];
    return code;
  }

  async function listen(): Promise<{ server: Server; port: number }> {
    const server = createServer().listen(0);
    await once(server, 'listening');
    return { server, port: (server.address() as AddressInfo).port };
  }

  async function close(server: Server): Promise<void> {
    server.close();
    await once(server, 'close');
  }

  async function getUnusedPort(): Promise<number> {
    const { server, port } = await listen();
    await close(server);
    return port;
  }

  async function countSessions(): Promise<number> {
    const { rows } = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_stat_activity
       WHERE application_name = $1`,
      [sessionName],
    );
    return rows[0].count;
  }

  /** 程序結束後，伺服器需要短暫時間才會移除連線。 */
  async function expectNoSessions(): Promise<void> {
    for (let i = 0; i < 20 && (await countSessions()) > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(await countSessions()).toBe(0);
  }

  const wrongPassword = (password: string) => {
    const target = new URL(url);
    target.password = password;
    return target.href;
  };

  it.each<[string, (password: string, port: number) => string, string]>([
    [
      'an invalid URL',
      (password) => `postgresql://user:${password}@127.0.0.1:invalid/app`,
      'ERR_INVALID_URL',
    ],
    [
      'an unreachable database',
      (password, port) => `postgresql://user:${password}@127.0.0.1:${port}/app`,
      'DatabaseNotReachable',
    ],
    ['a wrong password', wrongPassword, 'AuthenticationFailed'],
  ])(
    'should exit with code 1 without leaking secrets when DATABASE_URL has %s',
    async (_name, getUrl, reason) => {
      const password = randomUUID();
      const databaseUrl = getUrl(password, await getUnusedPort());

      const code = await waitForExit(start(databaseUrl, await getUnusedPort()));

      expect(code).toBe(1);
      expect(output).toContain(FAILURE);
      expect(output).toContain(reason);
      expect(output).not.toContain(password);
      expect(output).not.toContain('postgresql://');
      await expectNoSessions();
    },
    20_000,
  );

  it('should exit with code 1 when DATABASE_URL is missing', async () => {
    const code = await waitForExit(start(undefined, await getUnusedPort()));

    expect(code).toBe(1);
    expect(output).toContain(`${FAILURE}TypeError`);
    expect(output).toContain('"DATABASE_URL" does not exist');
  }, 20_000);

  it('should close the database connection when the port is in use', async () => {
    const { server, port } = await listen();
    try {
      const code = await waitForExit(start(url, port));

      expect(code).toBe(1);
      expect(output).toContain('PostgreSQL connected successfully');
      expect(output).toContain('EADDRINUSE');
      expect(output).toContain('PostgreSQL disconnected');
      expect(output).not.toContain(new URL(url).password);
      await expectNoSessions();
    } finally {
      await close(server);
    }
  }, 20_000);

  it.each(['hang', 'reject'])(
    'should still exit with code 1 when closing resources fails: %s',
    async (mode) => {
      const password = randomUUID();
      const databaseUrl = `postgresql://user:${password}@127.0.0.1:${await getUnusedPort()}/app`;

      const code = await waitForExit(
        start(databaseUrl, await getUnusedPort(), {
          BROKEN_CLOSE: mode,
          BROKEN_CLOSE_MESSAGE: databaseUrl,
        }),
      );

      expect(code).toBe(1);
      expect(output).toContain(FAILURE);
      expect(output.includes('啟動失敗後無法正常關閉')).toBe(mode === 'reject');
      expect(output).not.toContain(password);
    },
    20_000,
  );

  it('should keep running and serve the Health Check after a normal start', async () => {
    const port = await getUnusedPort();
    const started = start(url, port);
    while (!output.includes('successfully started')) {
      await Promise.race([
        once(started.stdout!, 'data'),
        once(started, 'exit').then(() => {
          throw new Error('後端提前結束');
        }),
      ]);
    }

    await request(`http://127.0.0.1:${port}`).get('/api/v1/health').expect(200);
    expect(await countSessions()).toBe(1);
    expect(started.exitCode).toBeNull();
    expect(output).not.toContain(FAILURE);
  }, 20_000);
});
