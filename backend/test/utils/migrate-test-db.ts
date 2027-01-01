import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  findMigrationBlockers,
  readDatabaseSnapshot,
} from './check-migration-readiness';
import { TestDatabaseGuardError } from './test-database-guard';
import {
  requireVerifiedSession,
  VerifiedTestSession,
} from './verified-session';
import { findSchemaProblems } from './verify-test-schema';

const BACKEND_DIR = resolve(__dirname, '../..');
const PRISMA_DIR = join(BACKEND_DIR, 'prisma');
const MIGRATIONS_DIR = join(PRISMA_DIR, 'migrations');
const SCHEMA_FILE = join(PRISMA_DIR, 'schema.prisma');
/** 明確指定，不讓 Prisma CLI 自行尋找其他設定檔。 */
const PROJECT_CONFIG = join(BACKEND_DIR, 'prisma7.config.ts');
const PRISMA_CLI = join(
  dirname(require.resolve('prisma/package.json')),
  'build/index.js',
);

export interface MigrateResult {
  ok: boolean;
  output: string;
}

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

/** 只在本模組內使用。對外的函式都必須先通過 Session 驗證。 */
function spawnPrisma(
  session: VerifiedTestSession,
  configFile: string,
  args: string[],
): MigrateResult {
  const result = spawnSync(
    process.execPath,
    [PRISMA_CLI, 'migrate', ...args, '--config', configFile],
    {
      cwd: BACKEND_DIR,
      env: buildPrismaEnv(process.env, session.url),
      encoding: 'utf8',
    },
  );
  const output = `${result.stdout}${result.stderr}`;
  return { ok: result.status === 0, output };
}

/** status 只讀取資料，同時用來確認 Prisma 以此設定檔實際連線的目標。 */
function spawnStatus(
  session: VerifiedTestSession,
  configFile: string,
): MigrateResult {
  const status = spawnPrisma(session, configFile, ['status']);
  assertPrismaTarget(status.output, session.url);
  return status;
}

/**
 * 執行會異動資料庫的指令。不提供 reset、db push 或 migrate dev。
 * 依序確認 Session、執行鎖與 Prisma 的實際目標，任何一項不符都不會啟動異動指令。
 */
async function spawnMutation(
  session: VerifiedTestSession,
  configFile: string,
  args: ['deploy'] | ['resolve', '--rolled-back', string],
): Promise<MigrateResult> {
  await session.assertCanMutate();
  spawnStatus(session, configFile);
  // status 執行期間連線可能中斷，因此緊接在異動之前再確認一次
  await session.assertCanMutate();
  return spawnPrisma(session, configFile, args);
}

export async function readMigrationStatus(
  value: VerifiedTestSession,
): Promise<MigrateResult> {
  const session = requireVerifiedSession(value);
  await session.assertActive();
  return spawnStatus(session, PROJECT_CONFIG);
}

/** 比對資料庫與 schema.prisma，只讀取資料。 */
export async function readMigrationDiff(
  value: VerifiedTestSession,
): Promise<MigrateResult> {
  const session = requireVerifiedSession(value);
  await session.assertActive();
  spawnStatus(session, PROJECT_CONFIG);
  return spawnPrisma(session, PROJECT_CONFIG, [
    'diff',
    '--from-config-datasource',
    `--to-schema=${SCHEMA_FILE}`,
    '--exit-code',
  ]);
}

async function printSnapshot(
  session: VerifiedTestSession,
  title: string,
): Promise<void> {
  const snapshot = await readDatabaseSnapshot(session.client);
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

/** 取得執行鎖並完成所有檢查後，才套用 Migration。 */
export async function deployToTestDatabase(
  value: VerifiedTestSession,
): Promise<void> {
  const session = requireVerifiedSession(value);
  await session.acquireLock();

  spawnStatus(session, PROJECT_CONFIG);
  console.log('✓ Prisma CLI 的連線目標與測試資料庫一致');
  await printSnapshot(session, '套用前');

  const blockers = await findMigrationBlockers(session.client);
  if (blockers.length > 0) {
    throw new Error(
      `套用前檢查未通過，沒有執行任何 Migration，也沒有修改資料：\n- ${blockers.join('\n- ')}`,
    );
  }
  console.log(
    '✓ 套用前檢查通過：沒有不相容或重複的帳號，也沒有失敗的 Migration',
  );

  const deploy = await spawnMutation(session, PROJECT_CONFIG, ['deploy']);
  console.log(deploy.output.trim());
  if (!deploy.ok) {
    throw new Error('prisma migrate deploy 失敗');
  }
  await printSnapshot(session, '套用後');
}

/**
 * 以下三個函式只供 Migration 生命週期測試使用，必須是由空白開始的可拋棄資料庫。
 * 除了套用前檢查，其餘保護（身分、Session、執行鎖、Prisma 目標）都不能略過。
 */

/** 刻意略過帳號相容性檢查，確認資料庫本身會拒絕不合法的資料。 */
export async function deployWithoutReadinessCheck(
  value: VerifiedTestSession,
): Promise<MigrateResult> {
  const session = requireVerifiedSession(value);
  session.assertDisposable();
  return spawnMutation(session, PROJECT_CONFIG, ['deploy']);
}

/** 將失敗的 Migration 標記為已回復。名稱必須是專案內的 Migration。 */
export async function resolveRolledBack(
  value: VerifiedTestSession,
  migration: string,
): Promise<MigrateResult> {
  const session = requireVerifiedSession(value);
  session.assertDisposable();
  assertProjectMigration(migration);
  return spawnMutation(session, PROJECT_CONFIG, [
    'resolve',
    '--rolled-back',
    migration,
  ]);
}

/**
 * 套用指定 Migration 之前的所有 Migration，用來建立升級前的資料庫。
 * 設定檔由此函式產生，呼叫端無法指定設定檔、目錄或 URL。
 */
export async function deployMigrationsBefore(
  value: VerifiedTestSession,
  migration: string,
): Promise<MigrateResult> {
  const session = requireVerifiedSession(value);
  session.assertDisposable();
  assertProjectMigration(migration);

  const directory = mkdtempSync(join(tmpdir(), 'grandmaok-migrations-'));
  try {
    const migrations = join(directory, 'migrations');
    mkdirSync(migrations);
    for (const name of readdirSync(MIGRATIONS_DIR)) {
      // Migration 名稱以時間戳開頭；migration_lock.toml 也需要複製
      if (name < migration || name === 'migration_lock.toml') {
        cpSync(join(MIGRATIONS_DIR, name), join(migrations, name), {
          recursive: true,
        });
      }
    }
    const configFile = join(directory, 'prisma.config.js');
    writeFileSync(
      configFile,
      [
        'module.exports = {',
        `  schema: ${JSON.stringify(SCHEMA_FILE)},`,
        `  migrations: { path: ${JSON.stringify(migrations)} },`,
        '  datasource: { url: process.env.DATABASE_URL },',
        '};\n',
      ].join('\n'),
    );
    return await spawnMutation(session, configFile, ['deploy']);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

/** 只接受專案內的 Migration 目錄名稱，避免傳入其他 CLI 參數。 */
function assertProjectMigration(name: string): void {
  if (
    !/^\d{14}_\w+$/.test(name) ||
    !existsSync(join(MIGRATIONS_DIR, name, 'migration.sql'))
  ) {
    throw new TestDatabaseGuardError('不是專案內的 Migration');
  }
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const session = await VerifiedTestSession.open();

  try {
    console.log('✓ 連線字串與伺服器身分驗證通過');

    if (!checkOnly) {
      await deployToTestDatabase(session);
    }

    const status = await readMigrationStatus(session);
    if (!status.ok) {
      throw new Error('Migration 尚未完整套用，請執行 npm run test:db:migrate');
    }
    console.log('✓ Migration 已全部套用');

    const problems = await findSchemaProblems(session.client);
    if (problems.length > 0) {
      throw new Error(`資料庫驗證失敗：\n- ${problems.join('\n- ')}`);
    }
    console.log('✓ 資料庫約束、Partial Unique Index 與 4 個角色 Seed 正確');
  } finally {
    await session.close();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : '發生未預期的錯誤');
    process.exitCode = 1;
  });
}
