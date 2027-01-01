import type { Client } from 'pg';
import { readDatabaseSnapshot } from './utils/check-migration-readiness';
import {
  deployMigrationsBefore,
  deployToTestDatabase,
  deployWithoutReadinessCheck,
  readMigrationStatus,
  resolveRolledBack,
} from './utils/migrate-test-db';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';
import { VerifiedTestSession } from './utils/verified-session';

const MIGRATION = '20270101155358_add_member_account_normalization_check';

/**
 * CR-018：以真實的測試資料庫確認 Session 的保護。
 * E2E 執行期間，執行鎖由 global-setup 的連線持有，因此這裡的 Session 都不能異動資料庫。
 * 錯誤目標的情境以替身測試，見 utils/migration-session.spec.ts。
 */
describe('Migration session (e2e)', () => {
  let client: Client;
  let session: VerifiedTestSession;
  let before: unknown;

  const readState = async () => [
    await readDatabaseSnapshot(client),
    (await client.query('SELECT * FROM public._prisma_migrations ORDER BY id'))
      .rows,
  ];

  beforeAll(async () => {
    ({ client } = await connectVerifiedTestDatabase());
  });

  beforeEach(async () => {
    before = await readState();
    session = await VerifiedTestSession.open();
  });

  afterEach(async () => {
    await session.close();
    expect(await readState()).toEqual(before);
  });

  afterAll(() => client.end());

  it('should read the status without the run lock', async () => {
    expect((await readMigrationStatus(session)).ok).toBe(true);
  });

  it('should not treat a lock held by another connection as its own', async () => {
    await expect(session.acquireLock()).rejects.toThrow('另一個測試程序');
    await expect(session.assertCanMutate()).rejects.toThrow('執行鎖');
    await expect(deployToTestDatabase(session)).rejects.toThrow(
      '另一個測試程序',
    );
  });

  it('should not allow lifecycle operations on the shared database', async () => {
    await expect(session.claimEmptyDatabase()).rejects.toThrow('執行鎖');
    for (const mutate of [
      deployWithoutReadinessCheck,
      resolveRolledBack,
      deployMigrationsBefore,
    ]) {
      await expect(mutate(session, MIGRATION)).rejects.toThrow('可拋棄');
    }
  });

  it('should reject a closed session', async () => {
    await session.close();

    await expect(readMigrationStatus(session)).rejects.toThrow('已關閉或中斷');
    await expect(deployToTestDatabase(session)).rejects.toThrow('已關閉或中斷');
  });

  it('should reject a session terminated by the server', async () => {
    const { rows } = await session.client.query<{ pid: number }>(
      'SELECT pg_backend_pid() AS pid',
    );
    await client.query('SELECT pg_terminate_backend($1, 5000)', [rows[0].pid]);

    await expect(readMigrationStatus(session)).rejects.toThrow('已關閉或中斷');
    await expect(deployToTestDatabase(session)).rejects.toThrow('已關閉或中斷');
  });

  it('should read a snapshot with special table names safely', async () => {
    const names = [
      'Weird Name',
      'double"quote',
      "single'quote",
      "x', (SELECT 1)) --",
      'a"; DROP TABLE public.clubs; --',
      'back\\slash',
      '%s $1',
      '球場',
      'select',
    ];
    await client.query('BEGIN');
    try {
      for (const name of names) {
        const identifier = client.escapeIdentifier(name);
        await client.query(`CREATE TABLE public.${identifier} (id int)`);
        await client.query(`INSERT INTO public.${identifier} VALUES (1), (2)`);
      }

      const { rowCounts } = await readDatabaseSnapshot(client);

      expect(rowCounts).toEqual(
        expect.arrayContaining([
          ...names.map((name) => `${name}=2`),
          'clubs=0',
        ]),
      );
    } finally {
      await client.query('ROLLBACK');
    }
  });
});
