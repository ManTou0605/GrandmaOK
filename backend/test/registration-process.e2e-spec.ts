import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import request from 'supertest';
import { RegistrationData } from './utils/registration-data';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const BACKEND_DIR = join(__dirname, '..');
const NODE_MODULES = join(BACKEND_DIR, 'node_modules');
const PATH = '/api/v1/auth/register';
const PASSWORD = 'FAKE_SECRET correct horse';

/** 以正式建置結果啟動獨立程序，檢查正式環境的封鎖與完整的 stdout、stderr。 */
describe('Registration in a real process (e2e)', () => {
  let client: Client;
  let url: string;
  let data: RegistrationData;
  let buildDirectory: string;
  let directory: string;
  let child: ChildProcess;
  let output: string;
  let origin: string;
  let before: number[];

  beforeAll(async () => {
    ({ client, url } = await connectVerifiedTestDatabase());
    data = new RegistrationData(client);

    // 放在 node_modules 內才能載入套件，也不會覆蓋開發者的 dist
    const cache = join(NODE_MODULES, '.cache');
    mkdirSync(cache, { recursive: true });
    buildDirectory = mkdtempSync(join(cache, 'registration-e2e-'));
    const build = spawnSync(
      process.execPath,
      [
        join(NODE_MODULES, 'typescript/bin/tsc'),
        ...['-p', 'tsconfig.build.json', '--outDir', buildDirectory],
      ],
      { cwd: BACKEND_DIR, encoding: 'utf8' },
    );
    expect([build.stdout, build.status]).toEqual(['', 0]);
  }, 60_000);

  afterAll(async () => {
    rmSync(buildDirectory, { recursive: true });
    await client.end();
  });

  beforeEach(async () => {
    before = await data.countAll();
    // 在獨立目錄執行，ConfigModule 才不會讀取 backend/.env 而連線開發資料庫
    directory = mkdtempSync(join(tmpdir(), 'grandmaok-registration-'));
    output = '';
  });

  afterEach(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await once(child, 'exit');
    }
    rmSync(directory, { recursive: true });
    await data.cleanup();
    expect(await data.countAll()).toEqual(before);
    expect(output).not.toContain('FAKE_SECRET');
    expect(output).not.toContain('$argon2id$');
    expect(output).not.toContain(new URL(url).password);
    expect(output).not.toMatch(/\n\s+at /);
  });

  /** 啟動程序；回傳 true 代表開始監聽，false 代表自行結束。 */
  async function start(
    env: Record<string, string>,
    dotenv = '',
  ): Promise<boolean> {
    writeFileSync(join(directory, '.env'), dotenv);
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address() as AddressInfo;
    probe.close();
    await once(probe, 'close');
    origin = `http://127.0.0.1:${port}`;

    // 只傳入必要的變數，避免沿用 Jest 的 NODE_ENV 與 REGISTRATION_ENABLED
    const started = spawn(process.execPath, [join(buildDirectory, 'main.js')], {
      cwd: directory,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        DATABASE_URL: url,
        PORT: String(port),
        NO_COLOR: '1',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child = started;
    const append = (chunk: Buffer) => {
      output += chunk.toString();
    };
    started.stdout.on('data', append);
    started.stderr.on('data', append);
    let closed = false;
    started.on('close', () => {
      closed = true;
    });

    // 「successfully started」在開始監聽之前就會輸出，因此以 Health Check 確認
    while (!closed) {
      const ready = await request(origin)
        .get('/api/v1/health')
        .then(() => true)
        .catch(() => false);
      if (ready) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  }

  const input = () => ({
    account: data.createAccount(),
    password: PASSWORD,
    name: '王小明',
  });

  const ALL_ON = 'REGISTRATION_ENABLED=true\nSWAGGER_ENABLED=true\n';

  it.each<[string, Record<string, string>, string]>([
    [
      'environment variables',
      {
        NODE_ENV: 'production',
        REGISTRATION_ENABLED: 'true',
        SWAGGER_ENABLED: 'true',
      },
      '',
    ],
    ['.env', {}, `NODE_ENV=production\n${ALL_ON}`],
    [
      '.env that tries to replace NODE_ENV',
      { NODE_ENV: 'production' },
      `NODE_ENV=development\n${ALL_ON}`,
    ],
    ['a missing NODE_ENV', {}, ALL_ON],
  ])(
    'CR-011 should stay closed in production: %s',
    async (_name, env, dotenv) => {
      expect(await start(env, dotenv)).toBe(true);

      const response = await request(origin).post(PATH).send(input());
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
      await request(origin).get('/docs-json').expect(404);
      await request(origin).get('/api/v1/health').expect(200);
      expect(output).toContain('會員註冊 API：已關閉');
    },
    20_000,
  );

  it('N13 should register without writing secrets to stdout or stderr', async () => {
    expect(
      await start({ NODE_ENV: 'development', REGISTRATION_ENABLED: 'true' }),
    ).toBe(true);
    const body = input();

    const responses = [
      await request(origin).post(PATH).send(body),
      await request(origin).post(`${PATH}?q=FAKE_SECRET`).send(body),
      await request(origin)
        .post(PATH)
        .send({ ...input(), FAKE_SECRET: 'FAKE_SECRET' }),
      await request(origin)
        .post(PATH)
        .set('Content-Type', 'application/json')
        .send('{"FAKE_SECRET'),
      await request(origin).get('/FAKE_SECRET'),
    ];

    expect(responses.map((response) => response.status)).toEqual([
      201, 409, 400, 400, 404,
    ]);
    for (const response of responses) {
      expect(response.text).not.toMatch(/FAKE_SECRET|argon2/);
    }
    // 確認失敗確實寫入日誌，而不是沒有輸出
    for (const line of [
      `POST ${PATH} 409 ACCOUNT_ALREADY_EXISTS`,
      `POST ${PATH} 400 VALIDATION_ERROR`,
      `POST ${PATH} 400 BAD_REQUEST`,
      'GET unknown 404 NOT_FOUND',
    ]) {
      expect(output).toContain(`[HTTP] ${line} requestId=`);
    }
  }, 20_000);

  it.each([
    ['TRUST_PROXY', 'true'],
    ['TRUST_PROXY', '0.0.0.0/0'],
    ['REGISTER_THROTTLE_LIMIT', 'FAKE_SECRET'],
    ['PASSWORD_HASH_QUEUE_TIMEOUT_MS', '0'],
  ])(
    'U17 should refuse to start with %s=%s',
    async (key, value) => {
      expect(await start({ NODE_ENV: 'production', [key]: value })).toBe(false);

      expect(child.exitCode).toBe(1);
      expect(output).toContain(
        `後端啟動失敗（階段：create）：${key}：設定不合法`,
      );
      expect(output).not.toContain('PostgreSQL connected');
    },
    20_000,
  );
});
