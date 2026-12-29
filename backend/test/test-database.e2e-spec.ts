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
import { cleanupMembers, TestRun } from './utils/db-cleaner';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';
import { findSchemaProblems } from './utils/verify-test-schema';

const JEST_CLI = join(__dirname, '../node_modules/jest/bin/jest.js');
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
    const run = new TestRun();
    const otherRun = new TestRun();

    /** 測試專用資料：會員、PLAYER 授權與一筆稽核紀錄。 */
    async function createFixture(owner: TestRun): Promise<string> {
      const member = await client.query<{ member_id: string }>(
        `INSERT INTO members (account, password_hash, name, status)
         VALUES ($1, 'fixture-not-a-hash', 'E2E Fixture', 'ACTIVE')
         RETURNING member_id`,
        [owner.createAccount()],
      );
      const memberId = member.rows[0].member_id;
      const grant = await client.query<{ grant_id: string }>(
        `INSERT INTO role_grants (member_id, role_id, status)
         SELECT $1, role_id, 'ACTIVE' FROM roles WHERE code = 'PLAYER'
         RETURNING grant_id`,
        [memberId],
      );
      await client.query(
        `INSERT INTO audit_logs (actor_id, grant_id, action)
         VALUES ($1, $2, 'E2E_FIXTURE')`,
        [memberId, grant.rows[0].grant_id],
      );
      return memberId;
    }

    async function countRows(memberId: string): Promise<number[]> {
      const { rows } = await client.query<{ counts: number[] }>(
        `SELECT ARRAY[
           (SELECT count(*) FROM members WHERE member_id = $1),
           (SELECT count(*) FROM role_grants WHERE member_id = $1),
           (SELECT count(*) FROM audit_logs WHERE actor_id = $1)
         ]::int[] AS counts`,
        [memberId],
      );
      return rows[0].counts;
    }

    async function readRoles(): Promise<unknown[]> {
      return (
        await client.query<{ code: string }>(
          'SELECT * FROM roles ORDER BY code',
        )
      ).rows;
    }

    it('should remove only the data created by this run', async () => {
      const roles = await readRoles();
      const other = await createFixture(otherRun);
      const own = [await createFixture(run), await createFixture(run)];

      await cleanupMembers(client, run, own);

      expect(await countRows(own[0])).toEqual([0, 0, 0]);
      expect(await countRows(own[1])).toEqual([0, 0, 0]);
      expect(await countRows(other)).toEqual([1, 1, 1]);
      expect(await readRoles()).toEqual(roles);
      expect(roles).toHaveLength(4);

      await cleanupMembers(client, otherRun, [other]);
      expect(await countRows(other)).toEqual([0, 0, 0]);
    });

    it('should delete nothing when a member belongs to another run', async () => {
      const other = await createFixture(otherRun);
      const own = await createFixture(run);

      await expect(cleanupMembers(client, run, [own, other])).rejects.toThrow(
        '不屬於本次測試',
      );
      expect(await countRows(own)).toEqual([1, 1, 1]);
      expect(await countRows(other)).toEqual([1, 1, 1]);

      await cleanupMembers(client, run, [own]);
      await cleanupMembers(client, otherRun, [other]);
    });

    it('should delete nothing when a member does not exist', async () => {
      const own = await createFixture(run);

      await expect(
        cleanupMembers(client, run, [own, randomUUID()]),
      ).rejects.toThrow('部分會員不存在');
      expect(await countRows(own)).toEqual([1, 1, 1]);

      await cleanupMembers(client, run, [own]);
    });

    it('should roll back when other data still references a member', async () => {
      const other = await createFixture(otherRun);
      const own = await createFixture(run);
      const log = await client.query<{ log_id: string }>(
        `INSERT INTO audit_logs (actor_id, grant_id, action)
         SELECT $1, grant_id, 'E2E_FIXTURE' FROM role_grants
         WHERE member_id = $2 RETURNING log_id`,
        [other, own],
      );

      await expect(cleanupMembers(client, run, [own])).rejects.toMatchObject({
        code: '23503',
      });
      expect(await countRows(own)).toEqual([1, 1, 1]);
      expect(await countRows(other)).toEqual([1, 1, 2]);

      await client.query('DELETE FROM audit_logs WHERE log_id = $1', [
        log.rows[0].log_id,
      ]);
      await cleanupMembers(client, run, [own]);
      await cleanupMembers(client, otherRun, [other]);
    });
  });
});
