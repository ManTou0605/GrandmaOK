import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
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

/** 只允許這兩個指令；不提供 reset、db push 或 migrate dev。 */
type MigrateCommand = 'status' | 'deploy';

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

function runMigrate(command: MigrateCommand, url: string) {
  const result = spawnSync(process.execPath, [PRISMA_CLI, 'migrate', command], {
    cwd: BACKEND_DIR,
    env: buildPrismaEnv(process.env, url),
    encoding: 'utf8',
  });
  const output = `${result.stdout}${result.stderr}`;
  return { ok: result.status === 0, output };
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const { client, url } = await connectVerifiedTestDatabase();

  try {
    console.log('✓ 連線字串與伺服器身分驗證通過');

    if (!checkOnly) {
      await acquireTestRunLock(client);

      // status 只讀取資料。先用它確認 Prisma 的實際目標，才允許 deploy
      assertPrismaTarget(runMigrate('status', url).output, url);
      console.log('✓ Prisma CLI 的連線目標與測試資料庫一致');

      const deploy = runMigrate('deploy', url);
      console.log(deploy.output.trim());
      if (!deploy.ok) {
        throw new Error('prisma migrate deploy 失敗');
      }
    }

    const status = runMigrate('status', url);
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
