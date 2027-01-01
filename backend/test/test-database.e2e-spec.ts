import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import type { Client } from 'pg';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';
import e2eConfig from './jest-e2e.json';
import { cleanupTestData, TestRun, type TestDataIds } from './utils/db-cleaner';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';
import { findSchemaProblems } from './utils/verify-test-schema';

const JEST_CLI = join(__dirname, '../node_modules/jest/bin/jest.js');
const TS_NODE_CLI = join(__dirname, '../node_modules/ts-node/dist/bin.js');
const MIGRATE_SCRIPT = join(__dirname, 'utils/migrate-test-db.ts');
const DEV_URL = 'postgresql://grandmaok:unused@127.0.0.1:5433/grandmaok';

describe('Test database (e2e)', () => {
  let client: Client;
  let url: string;

  beforeAll(async () => {
    ({ client, url } = await connectVerifiedTestDatabase());
  });

  afterAll(() => client.end());

  it('should connect the application to the verified test database', async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = moduleFixture.createNestApplication();
    await app.init();

    const identity = await app.get(PrismaService).$queryRaw`
      SELECT current_database()::text AS "database",
             current_user::text AS "user",
             current_setting('cluster_name') AS "cluster"`;
    await app.close();

    expect(identity).toEqual([
      {
        database: 'grandmaok_test',
        user: 'grandmaok_test',
        cluster: 'grandmaok-test',
      },
    ]);
  });

  it('should have the expected constraints, indexes and role seeds', async () => {
    expect(await findSchemaProblems(client)).toEqual([]);
  });

  describe('guard failures stop Jest before any test file is loaded', () => {
    let directory: string;
    let probeFile: string;

    beforeEach(() => {
      directory = mkdtempSync(join(tmpdir(), 'grandmaok-probe-'));
      probeFile = join(directory, 'loaded.json');
    });

    afterEach(() => rmSync(directory, { recursive: true }));

    /** 以相同的 E2E 設定啟動另一個 Jest 程序，只執行 guard-probe.ts。 */
    function runProbe(
      env: Record<string, string>,
      { withGlobalSetup = true } = {},
    ) {
      const config: Record<string, unknown> = {
        ...e2eConfig,
        rootDir: __dirname,
        testRegex: 'guard-probe\\.ts$',
      };
      if (!withGlobalSetup) {
        delete config.globalSetup;
        delete config.globalTeardown;
      }

      const result = spawnSync(
        process.execPath,
        [
          '--experimental-vm-modules',
          JEST_CLI,
          '--config',
          JSON.stringify(config),
          '--runInBand',
        ],
        {
          env: { ...process.env, ...env, GUARD_PROBE_FILE: probeFile },
          encoding: 'utf8',
        },
      );
      return { status: result.status, output: result.stdout + result.stderr };
    }

    const wrongPassword = () => {
      const target = new URL(url);
      target.password = randomUUID();
      return target.href;
    };

    it.each<[string, () => string, string]>([
      ['G1 empty', () => '', '缺少 DATABASE_URL_TEST'],
      ['G1 invalid URL', () => 'not-a-url', '不是有效的 URL'],
      ['G2 development database', () => DEV_URL, 'Port 必須為 5434'],
      ['G3 wrong password', wrongPassword, '認證失敗'],
      ['G4 target override', () => `${url}?port=5433`, '不可附加任何參數'],
    ])('%s', (_name, getTestUrl, reason) => {
      // DATABASE_URL 刻意保留為開發資料庫，確認不會回退使用
      const env = { DATABASE_URL: DEV_URL, DATABASE_URL_TEST: getTestUrl() };

      for (const withGlobalSetup of [true, false]) {
        const { status, output } = runProbe(env, { withGlobalSetup });

        expect(status).not.toBe(0);
        expect(output).toContain(reason);
        expect(existsSync(probeFile)).toBe(false);
      }
    });

    it('should reject a second test process on the same database', () => {
      const { status, output } = runProbe({ DATABASE_URL_TEST: url });

      expect(status).not.toBe(0);
      expect(output).toContain('另一個測試程序正在使用測試資料庫');
      expect(existsSync(probeFile)).toBe(false);
    });

    it('should reject test:db:migrate while E2E holds the lock', async () => {
      const readMigrations = async () =>
        (
          await client.query<{ id: string }>(
            'SELECT * FROM public._prisma_migrations ORDER BY id',
          )
        ).rows;
      const before = await readMigrations();

      const result = spawnSync(
        process.execPath,
        [TS_NODE_CLI, MIGRATE_SCRIPT],
        {
          cwd: join(__dirname, '..'),
          env: { ...process.env, DATABASE_URL_TEST: url },
          encoding: 'utf8',
        },
      );

      expect(result.status).toBe(1);
      expect(result.stderr).toContain('另一個測試程序正在使用測試資料庫');
      // 取得鎖之前就中止，Prisma CLI 完全沒有執行
      expect(result.stdout).not.toContain('Prisma CLI');
      expect(await readMigrations()).toEqual(before);
    });

    it('should wait for the asynchronous guard before loading a test file', () => {
      const { status } = runProbe(
        { DATABASE_URL: DEV_URL, DATABASE_URL_TEST: url },
        { withGlobalSetup: false },
      );

      expect(status).toBe(0);
      expect(JSON.parse(readFileSync(probeFile, 'utf8'))).toEqual({
        usesTestUrl: true,
      });
    });
  });

  describe('G5 precise cleanup', () => {
    let run: TestRun;
    let otherRun: TestRun;
    let own: Fixture;
    let other: Fixture;
    let roles: unknown[];

    interface Fixture {
      memberId: string;
      grantId: string;
      logId: string;
      ids: TestDataIds;
    }

    beforeEach(async () => {
      run = new TestRun();
      otherRun = new TestRun();
      roles = await readRoles();
      own = await createFixture(run);
      other = await createFixture(otherRun);
    });

    // 每個情境結束後，兩次執行的資料都必須仍可精確清理，且角色 Seed 不變
    afterEach(async () => {
      await cleanupTestData(client, run, own.ids);
      await cleanupTestData(client, otherRun, other.ids);

      expect(await readRows(own)).toEqual([[], [], []]);
      expect(await readRows(other)).toEqual([[], [], []]);
      expect(await readRoles()).toEqual(roles);
      expect(roles).toHaveLength(4);
    });

    async function insertGrant(
      memberId: string,
      role: string,
    ): Promise<string> {
      const { rows } = await client.query<{ grant_id: string }>(
        `INSERT INTO public.role_grants (member_id, role_id, status)
         SELECT $1, role_id, 'ACTIVE' FROM public.roles WHERE code = $2
         RETURNING grant_id`,
        [memberId, role],
      );
      return rows[0].grant_id;
    }

    async function insertLog(
      actorId: string,
      grantId: string | null,
    ): Promise<string> {
      const { rows } = await client.query<{ log_id: string }>(
        `INSERT INTO public.audit_logs (actor_id, grant_id, action)
         VALUES ($1, $2, 'E2E_FIXTURE') RETURNING log_id`,
        [actorId, grantId],
      );
      return rows[0].log_id;
    }

    async function insertMember(owner: TestRun): Promise<string> {
      const { rows } = await client.query<{ member_id: string }>(
        `INSERT INTO public.members (account, password_hash, name, status)
         VALUES ($1, 'fixture-not-a-hash', 'E2E Fixture', 'ACTIVE')
         RETURNING member_id`,
        [owner.createAccount()],
      );
      return rows[0].member_id;
    }

    /** 測試專用資料：會員、PLAYER 授權與一筆稽核紀錄，並登記每個 ID。 */
    async function createFixture(owner: TestRun): Promise<Fixture> {
      const memberId = await insertMember(owner);
      const grantId = await insertGrant(memberId, 'PLAYER');
      const logId = await insertLog(memberId, grantId);
      const ids = {
        memberIds: [memberId],
        grantIds: [grantId],
        logIds: [logId],
      };
      owner.register(ids);
      return { memberId, grantId, logId, ids };
    }

    /** 讀取會員，以及與該會員有關的所有授權與稽核紀錄（完整內容）。 */
    async function readRows({ memberId }: Fixture): Promise<unknown[][]> {
      const results: unknown[][] = [];
      for (const sql of [
        'SELECT * FROM public.members WHERE member_id = $1',
        'SELECT * FROM public.role_grants WHERE member_id = $1 ORDER BY grant_id',
        'SELECT * FROM public.audit_logs WHERE actor_id = $1 ORDER BY log_id',
      ]) {
        results.push((await client.query<object>(sql, [memberId])).rows);
      }
      return results;
    }

    async function readRoles(): Promise<unknown[]> {
      return (
        await client.query<object>('SELECT * FROM public.roles ORDER BY code')
      ).rows;
    }

    /** 清理必須失敗，且兩次執行的所有資料與清理前完全相同。 */
    async function expectRejectedWithoutChanges(
      ids: TestDataIds,
      expected: object,
    ): Promise<void> {
      const before = [await readRows(own), await readRows(other)];

      await expect(cleanupTestData(client, run, ids)).rejects.toMatchObject(
        expected,
      );
      expect([await readRows(own), await readRows(other)]).toEqual(before);
    }

    const message = (text: string) => ({
      message: expect.stringContaining(text) as string,
    });

    /** 以精確 ID 移除情境中額外建立、刻意不登記的資料。 */
    const deleteLog = (logId: string) =>
      client.query('DELETE FROM public.audit_logs WHERE log_id = $1', [logId]);
    const deleteGrant = (grantId: string) =>
      client.query('DELETE FROM public.role_grants WHERE grant_id = $1', [
        grantId,
      ]);

    it('should remove only the registered data of this run', async () => {
      const second = await createFixture(run);
      const otherBefore = await readRows(other);

      await cleanupTestData(client, run, {
        memberIds: [own.memberId, second.memberId],
        grantIds: [own.grantId, second.grantId],
        logIds: [own.logId, second.logId],
      });

      expect(await readRows(own)).toEqual([[], [], []]);
      expect(await readRows(second)).toEqual([[], [], []]);
      expect(await readRows(other)).toEqual(otherBefore);

      own = await createFixture(run);
    });

    describe.each(['memberIds', 'grantIds', 'logIds'] as const)('%s', (key) => {
      const label = {
        memberIds: '會員',
        grantIds: '角色授權',
        logIds: '稽核紀錄',
      }[key];

      it('should reject an ID that this run did not register', async () => {
        const mixed = {
          ...own.ids,
          [key]: [...own.ids[key], ...other.ids[key]],
        };

        await expectRejectedWithoutChanges(mixed, message('未由本次測試登記'));
      });

      it('should reject data of another run even if registered', async () => {
        const mixed = {
          ...own.ids,
          [key]: [...own.ids[key], ...other.ids[key]],
        };
        run.register(mixed);

        await expectRejectedWithoutChanges(
          mixed,
          message(`不屬於本次測試的${label}`),
        );
      });

      it('should reject a registered ID that does not exist', async () => {
        const mixed = { ...own.ids, [key]: [...own.ids[key], randomUUID()] };
        run.register(mixed);

        await expectRejectedWithoutChanges(
          mixed,
          message(`部分${label}不存在`),
        );
      });
    });

    it('should roll back when the member has an unregistered grant', async () => {
      const grantId = await insertGrant(own.memberId, 'ORGANIZER');

      await expectRejectedWithoutChanges(own.ids, {
        code: '23503',
        constraint: 'role_grants_member_id_fkey',
      });

      await deleteGrant(grantId);
    });

    it('should roll back when the member has an unregistered audit log', async () => {
      const logId = await insertLog(own.memberId, null);

      await expectRejectedWithoutChanges(own.ids, {
        code: '23503',
        constraint: 'audit_logs_actor_id_fkey',
      });

      await deleteLog(logId);
    });

    it('should roll back when another run still references a grant', async () => {
      const logId = await insertLog(other.memberId, own.grantId);

      await expectRejectedWithoutChanges(own.ids, {
        code: '23503',
        constraint: 'audit_logs_grant_id_fkey',
      });

      await deleteLog(logId);
    });

    it('should not delete a log of this member that refers to another run', async () => {
      const logId = await insertLog(own.memberId, other.grantId);
      const ids = { ...own.ids, logIds: [own.logId, logId] };

      await expectRejectedWithoutChanges(own.ids, { code: '23503' });
      await expectRejectedWithoutChanges(ids, message('未由本次測試登記'));
      run.register(ids);
      await expectRejectedWithoutChanges(
        ids,
        message('不屬於本次測試的稽核紀錄'),
      );

      await deleteLog(logId);
    });

    it('should not delete a log that refers to a role application', async () => {
      const application = await client.query<{ application_id: string }>(
        `INSERT INTO public.role_applications
           (member_id, role_id, status, application_type, reason)
         SELECT $1, role_id, 'PENDING', 'CREATE_NEW', 'E2E Fixture'
         FROM public.roles WHERE code = 'ORGANIZER'
         RETURNING application_id`,
        [own.memberId],
      );
      const applicationId = application.rows[0].application_id;
      await client.query(
        'UPDATE public.audit_logs SET application_id = $1 WHERE log_id = $2',
        [applicationId, own.logId],
      );

      await expectRejectedWithoutChanges(
        own.ids,
        message('不屬於本次測試的稽核紀錄'),
      );

      await client.query(
        'UPDATE public.audit_logs SET application_id = NULL WHERE log_id = $1',
        [own.logId],
      );
      await client.query(
        'DELETE FROM public.role_applications WHERE application_id = $1',
        [applicationId],
      );
    });

    it.each(['role_grants', 'members', 'COMMIT'])(
      'should restore everything when the transaction fails at %s',
      async (step) => {
        const query = client.query.bind(client) as (
          ...args: unknown[]
        ) => Promise<{ rowCount: number | null }>;
        const deleted: (number | null)[] = [];
        // 同一條連線，只在指定的步驟改為失敗
        const failing = Object.create(client, {
          query: {
            value: async (...args: unknown[]) => {
              const sql = String(args[0]);
              if (
                sql === step ||
                sql.startsWith(`DELETE FROM public.${step} `)
              ) {
                throw new Error('模擬中途失敗');
              }
              const result = await query(...args);
              if (sql.startsWith('DELETE')) {
                deleted.push(result.rowCount);
              }
              return result;
            },
          },
        }) as Client;
        const before = await readRows(own);

        await expect(cleanupTestData(failing, run, own.ids)).rejects.toThrow(
          '模擬中途失敗',
        );

        // 失敗前確實已刪除部分資料，復原後內容完全相同
        expect(deleted).toEqual(
          { role_grants: [1], members: [1, 1], COMMIT: [1, 1, 1] }[step],
        );
        expect(await readRows(own)).toEqual(before);
      },
    );

    it('should verify the server identity in the same transaction', async () => {
      const spy = jest.spyOn(client, 'query');
      await cleanupTestData(client, run, own.ids);
      const statements = spy.mock.calls.map(([sql]) => String(sql));
      spy.mockRestore();

      expect(statements[0]).toBe('BEGIN');
      expect(statements[1]).toContain("current_setting('cluster_name')");
      expect(statements.at(-1)).toBe('COMMIT');

      own = await createFixture(run);
    });

    it('should ignore search_path and only use the public schema', async () => {
      const session = await connectVerifiedTestDatabase();
      try {
        // 暫存資料表優先於 public，若 SQL 沒有指定 Schema 就會選到這些空表
        await session.client.query(
          `CREATE TEMP TABLE members (LIKE public.members);
           CREATE TEMP TABLE role_grants (LIKE public.role_grants);
           CREATE TEMP TABLE audit_logs (LIKE public.audit_logs);`,
        );
        await cleanupTestData(session.client, run, own.ids);
      } finally {
        await session.client.end();
      }

      expect(await readRows(own)).toEqual([[], [], []]);
      own = await createFixture(run);
    });

    it('should rely on foreign keys that never cascade a delete', async () => {
      const { rows } = await client.query<{ name: string; action: string }>(
        `SELECT conname AS name, confdeltype AS action FROM pg_constraint
         WHERE contype = 'f' AND confrelid IN (
           'public.members'::regclass,
           'public.role_grants'::regclass,
           'public.audit_logs'::regclass
         )`,
      );

      expect(rows).toHaveLength(7);
      expect(rows.filter(({ action }) => action !== 'r')).toEqual([]);
    });
  });
});
