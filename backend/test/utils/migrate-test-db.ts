import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import type { Client } from 'pg';
import {
  findMigrationBlockers,
  readDatabaseSnapshot,
} from './check-migration-readiness';
import {
  connectVerifiedTestDatabase,
  TestDatabaseGuardError,
} from './test-database-guard';
import { acquireTestRunLock } from './test-run-lock';
import { findSchemaProblems } from './verify-test-schema';

const BACKEND_DIR = resolve(__dirname, '../..');
const PRISMA_CLI = join(
  dirname(require.resolve('prisma/package.json')),
  'build/index.js',
);

/**
 * 只允許這些指令；不提供 reset、db push 或 migrate dev。
 * diff 只讀取資料；resolve 只用於 Migration 生命週期測試，標記失敗的 Migration 已回復。
 */
type MigrateArgs =
  | ['status']
  | ['deploy']
  | ['diff', ...string[]]
  | ['resolve', '--rolled-back', string];

/** 只在子程序中覆蓋 DATABASE_URL，不修改目前程序、系統或 .env 的設定。 */
export function buildPrismaEnv(
  env: NodeJS.ProcessEnv,
  url: string,
): NodeJS.ProcessEnv {
  // DOTENV_* 可讓 .env 覆蓋已驗證的 DATABASE_URL，因此全部移除
  const safeEntries = Object.entries(env).filter(
    ([key]) => !key.toUpperCase().startsWith('DOTENV_'),
  );
  return { ...Object.fromEntries(safeEntries), DATABASE_URL: url };
}

/** 確認 Prisma CLI 回報的連線目標，與已驗證的測試資料庫相同。 */
export function assertPrismaTarget(output: string, url: string): void {
  const { host, pathname } = new URL(url);
  const expected = `PostgreSQL database "${pathname.slice(1)}", schema "public" at "${host}"`;
  if (!output.includes(expected)) {
    throw new TestDatabaseGuardError('Prisma CLI 的連線目標與測試資料庫不同');
  }
}

/** configFile 只用於生命週期測試，指定較舊的 Migration 目錄。 */
export function runMigrate(
  args: MigrateArgs,
  url: string,
  configFile?: string,
): { ok: boolean; output: string } {
  const config = configFile ? ['--config', configFile] : [];
  const result = spawnSync(
    process.execPath,
    [PRISMA_CLI, 'migrate', ...args, ...config],
    {
      cwd: BACKEND_DIR,
      env: buildPrismaEnv(process.env, url),
      encoding: 'utf8',
    },
  );
  const output = `${result.stdout}${result.stderr}`;
  return { ok: result.status === 0, output };
}

async function printSnapshot(client: Client, title: string): Promise<void> {
  const snapshot = await readDatabaseSnapshot(client);
  console.log(
    [
      `--- ${title}`,
      `約束 ${snapshot.constraints.length}、索引 ${snapshot.indexes.length}`,
      `角色：${snapshot.roles.join('、') || '無'}`,
      `資料筆數：${snapshot.rowCounts.join('、') || '無資料表'}`,
      `Migration：${snapshot.migrations.join('、') || '無紀錄'}`,
      '---',
    ].join('\n'),
  );
}

/** 取得執行鎖並完成所有檢查後，才套用 Migration。client 必須已通過身分驗證。 */
export async function deployToTestDatabase(
  client: Client,
  url: string,
): Promise<void> {
  await acquireTestRunLock(client);

  // status 只讀取資料。先用它確認 Prisma 的實際目標，才允許 deploy
  assertPrismaTarget(runMigrate(['status'], url).output, url);
  console.log('✓ Prisma CLI 的連線目標與測試資料庫一致');
  await printSnapshot(client, '套用前');

  const blockers = await findMigrationBlockers(client);
  if (blockers.length > 0) {
    throw new Error(
      `套用前檢查未通過，沒有執行任何 Migration，也沒有修改資料：\n- ${blockers.join('\n- ')}`,
    );
  }
  console.log(
    '✓ 套用前檢查通過：沒有不相容或重複的帳號，也沒有失敗的 Migration',
  );

  const deploy = runMigrate(['deploy'], url);
  console.log(deploy.output.trim());
  if (!deploy.ok) {
    throw new Error('prisma migrate deploy 失敗');
  }
  await printSnapshot(client, '套用後');
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const { client, url } = await connectVerifiedTestDatabase();

  try {
    console.log('✓ 連線字串與伺服器身分驗證通過');

    if (!checkOnly) {
      await deployToTestDatabase(client, url);
    }

    const status = runMigrate(['status'], url);
    assertPrismaTarget(status.output, url);
    if (!status.ok) {
      throw new Error('Migration 尚未完整套用，請執行 npm run test:db:migrate');
    }
    console.log('✓ Migration 已全部套用');

    const problems = await findSchemaProblems(client);
    if (problems.length > 0) {
      throw new Error(`資料庫驗證失敗：\n- ${problems.join('\n- ')}`);
    }
    console.log('✓ 資料庫約束、Partial Unique Index 與 4 個角色 Seed 正確');
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : '發生未預期的錯誤');
    process.exitCode = 1;
  });
}
