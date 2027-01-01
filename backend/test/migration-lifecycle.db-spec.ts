import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Client } from 'pg';
import {
  type DatabaseSnapshot,
  findMigrationBlockers,
  readDatabaseSnapshot,
} from './utils/check-migration-readiness';
import { cleanupTestData, TestRun, type TestDataIds } from './utils/db-cleaner';
import {
  assertPrismaTarget,
  deployToTestDatabase,
  runMigrate,
} from './utils/migrate-test-db';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';
import { acquireTestRunLock } from './utils/test-run-lock';
import {
  EXPECTED_CHECKS,
  findSchemaProblems,
} from './utils/verify-test-schema';

const PRISMA_DIR = join(__dirname, '../prisma');
const MIGRATION = readdirSync(join(PRISMA_DIR, 'migrations')).find((name) =>
  name.endsWith('_add_member_account_normalization_check'),
)!;
const ACCOUNT_CHECK = EXPECTED_CHECKS[0];
const MISSING_CHECK = `CHECK Constraint ${ACCOUNT_CHECK.name}：不存在`;
const DIFF: ['diff', ...string[]] = [
  'diff',
  '--from-config-datasource',
  '--to-schema=prisma/schema.prisma',
  '--exit-code',
];

/**
 * 帳號約束 Migration 的完整生命週期。各項測試依序執行，後面的項目依賴前面的結果。
 *
 * 只能在剛啟動的空白測試資料庫執行（先 test:db:down，再 test:db:up），
 * 全程由同一條已驗證的連線持有執行鎖。結束後資料庫為已套用全部 Migration 的狀態。
 */
describe('Member account migration lifecycle', () => {
  let client: Client;
  let url: string;
  let directory: string;
  let oldConfig: string;
  let run: TestRun;
  let valid: TestDataIds;
  let invalid: TestDataIds;
  let before: DatabaseSnapshot;
  let membersBefore: unknown[];

  beforeAll(async () => {
    ({ client, url } = await connectVerifiedTestDatabase());
    await acquireTestRunLock(client);
    const { rows } = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_class
       WHERE relnamespace = 'public'::regnamespace`,
    );
    if (rows[0].count > 0) {
      throw new Error(
        '測試資料庫不是空白的。請先執行 npm run test:db:down 與 npm run test:db:up',
      );
    }

    // 只含既有兩個 Migration 的目錄，用來建立升級前的資料庫；不修改專案內的檔案
    directory = mkdtempSync(join(tmpdir(), 'grandmaok-migrations-'));
    const migrations = join(directory, 'migrations');
    mkdirSync(migrations);
    for (const name of readdirSync(join(PRISMA_DIR, 'migrations'))) {
      if (name !== MIGRATION) {
        cpSync(join(PRISMA_DIR, 'migrations', name), join(migrations, name), {
          recursive: true,
        });
      }
    }
    oldConfig = join(directory, 'prisma.config.js');
    writeFileSync(
      oldConfig,
      `module.exports = ${JSON.stringify({
        schema: join(PRISMA_DIR, 'schema.prisma'),
        migrations: { path: migrations },
      }).slice(0, -1)}, datasource: { url: process.env.DATABASE_URL } };\n`,
    );
    run = new TestRun();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterAll(async () => {
    await client.end();
    if (directory) {
      rmSync(directory, { recursive: true });
    }
  });

  const readMembers = async () =>
    (
      await client.query<object>(
        'SELECT * FROM public.members ORDER BY member_id',
      )
    ).rows;

  /** 登記並回傳專用 Fixture；帳號含本次識別碼，只能由 cleanupTestData 清除。 */
  async function createMember(account: string): Promise<TestDataIds> {
    const { rows } = await client.query<{ member_id: string }>(
      `INSERT INTO public.members (account, password_hash, name, status)
       VALUES ($1, 'fixture-not-a-hash', 'Lifecycle Fixture', 'ACTIVE')
       RETURNING member_id`,
      [account],
    );
    const ids = { memberIds: [rows[0].member_id], grantIds: [], logIds: [] };
    run.register(ids);
    return ids;
  }

  /** 結構與資料都和套用前相同，只有 Migration 紀錄可能不同。 */
  async function expectNothingChanged(): Promise<void> {
    const { columns, constraints, indexes, roles } =
      await readDatabaseSnapshot(client);
    expect({ columns, constraints, indexes, roles }).toEqual({
      columns: before.columns,
      constraints: before.constraints,
      indexes: before.indexes,
      roles: before.roles,
    });
    expect(await readMembers()).toEqual(membersBefore);
    expect(await findSchemaProblems(client)).toEqual([MISSING_CHECK]);
  }

  it('1. should allow an empty database', async () => {
    expect(await findMigrationBlockers(client)).toEqual([]);
  });

  it('2. should create a database with the two existing migrations', async () => {
    assertPrismaTarget(runMigrate(['status'], url, oldConfig).output, url);
    const deploy = runMigrate(['deploy'], url, oldConfig);

    expect(deploy.output).toContain('2 migrations found');
    expect(deploy.ok).toBe(true);
    // 尚未套用新 Migration，驗證程式必須指出唯一的缺漏
    expect(await findSchemaProblems(client)).toEqual([MISSING_CHECK]);
  });

  it('3. should show that an empty diff does not prove the CHECK exists', () => {
    const diff = runMigrate(DIFF, url);

    expect(diff.output).toContain('No difference detected');
    expect(diff.ok).toBe(true);
  });

  it('4. should stop before deploying when an account is incompatible', async () => {
    valid = await createMember(run.createAccount());
    invalid = await createMember(`e2e-${run.id}-Invalid@example.test`);
    before = await readDatabaseSnapshot(client);
    membersBefore = await readMembers();

    await expect(deployToTestDatabase(client, url)).rejects.toThrow(
      `會員帳號未正規化（大寫）：member_id ${invalid.memberIds[0]}`,
    );

    expect(await readDatabaseSnapshot(client)).toEqual(before);
    await expectNothingChanged();
  });

  it('5. should fail without a partial constraint when the check is bypassed', async () => {
    // 刻意略過套用前檢查，確認資料庫本身也會拒絕
    const deploy = runMigrate(['deploy'], url);

    expect(deploy.ok).toBe(false);
    expect(deploy.output).toContain('P3018');
    expect(deploy.output).toContain('23514');
    expect(deploy.output).toContain(ACCOUNT_CHECK.name);
    await expectNothingChanged();
    expect((await readDatabaseSnapshot(client)).migrations).toEqual([
      ...before.migrations,
      `${MIGRATION} 失敗`,
    ]);
  });

  it('6. should block further deploys until the failure is resolved', async () => {
    const deploy = runMigrate(['deploy'], url);

    expect(deploy.ok).toBe(false);
    expect(deploy.output).toContain('P3009');
    await expect(deployToTestDatabase(client, url)).rejects.toThrow(
      `Migration 曾經失敗且尚未回復：${MIGRATION}`,
    );
    await expectNothingChanged();
  });

  it('7. should deploy after removing the fixture and resolving the failure', async () => {
    await cleanupTestData(client, run, invalid);
    membersBefore = membersBefore.filter(
      (row) =>
        (row as { member_id: string }).member_id !== invalid.memberIds[0],
    );
    const resolve = runMigrate(['resolve', '--rolled-back', MIGRATION], url);
    expect(resolve.output).toContain('marked as rolled back');
    expect(resolve.ok).toBe(true);
    await expectNothingChanged();

    await deployToTestDatabase(client, url);

    expect(await findSchemaProblems(client)).toEqual([]);
    expect((await readDatabaseSnapshot(client)).migrations).toEqual([
      ...before.migrations,
      `${MIGRATION} 已回復`,
      `${MIGRATION} 已套用`,
    ]);
  });

  it('8. D4 should add only the new CHECK and keep everything else', async () => {
    const after = await readDatabaseSnapshot(client);
    const added = `members ${ACCOUNT_CHECK.name} type=c validated=true ${ACCOUNT_CHECK.definition}`;

    expect(after.constraints.filter((line) => line !== added)).toEqual(
      before.constraints,
    );
    expect(after.constraints).toHaveLength(before.constraints.length + 1);
    expect(after.columns).toEqual(before.columns);
    expect(after.indexes).toEqual(before.indexes);
    expect(after.roles).toEqual(before.roles);
    expect(await readMembers()).toEqual(membersBefore);
  });

  it('9. should have nothing left to deploy and no difference', async () => {
    const snapshot = await readDatabaseSnapshot(client);
    const deploy = runMigrate(['deploy'], url);
    const diff = runMigrate(DIFF, url);

    expect(deploy.output).toContain('No pending migrations to apply');
    expect(deploy.ok).toBe(true);
    expect(diff.output).toContain('No difference detected');
    expect(diff.ok).toBe(true);
    expect(await readDatabaseSnapshot(client)).toEqual(snapshot);
  });

  it('10. should remove the remaining fixture exactly', async () => {
    await cleanupTestData(client, run, valid);

    expect(await readMembers()).toEqual([]);
  });

  /**
   * CONCURRENTLY 不能在 Transaction 中執行，因此只在這個可拋棄的資料庫測試。
   * 由另一條連線擋住建立過程，再逾時取消，PostgreSQL 就會留下未完成的同名索引。
   */
  it.each([
    [
      'not ready and invalid',
      'BEGIN; LOCK TABLE public.role_grants IN ROW EXCLUSIVE MODE',
      ['無效（indisvalid）', '尚未就緒（indisready）'],
    ],
    [
      'ready but invalid',
      'BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT 1',
      ['無效（indisvalid）'],
    ],
  ])(
    '11. should report a real index that is %s',
    async (_n, block, problems) => {
      const index = 'role_grants_active_member_role_uq';
      const original = `${index}_original`;
      const blocker = await connectVerifiedTestDatabase();
      await client.query(`ALTER INDEX public.${index} RENAME TO ${original}`);
      try {
        await blocker.client.query(block);
        await client.query(`SET statement_timeout = '1s'`);
        await expect(
          client.query(
            `CREATE UNIQUE INDEX CONCURRENTLY ${index}
           ON public.role_grants (member_id, role_id) WHERE status = 'ACTIVE'`,
          ),
        ).rejects.toMatchObject({ code: '57014' });
        await client.query('RESET statement_timeout');

        expect(await findSchemaProblems(client)).toEqual(
          problems.map((problem) => `Unique Index ${index}：${problem}`),
        );
      } finally {
        await blocker.client.end();
        await client.query('RESET statement_timeout');
        await client.query(`DROP INDEX IF EXISTS public.${index}`);
        await client.query(`ALTER INDEX public.${original} RENAME TO ${index}`);
      }
      expect(await findSchemaProblems(client)).toEqual([]);
      expect((await readDatabaseSnapshot(client)).indexes).toEqual(
        before.indexes,
      );
    },
  );
});
