import { type Client, escapeIdentifier } from 'pg';

type Queryable = Pick<Client, 'query'>;

async function exists(client: Queryable, table: string): Promise<boolean> {
  const { rows } = await client.query<{ found: boolean }>(
    'SELECT to_regclass($1) IS NOT NULL AS found',
    [table],
  );
  return rows[0].found;
}

/**
 * 套用 Migration 前的檢查，只讀取資料，不修正任何內容。
 * 空陣列代表可以套用；空白資料庫沒有資料表，視為可以套用。
 *
 * 訊息只列出 member_id，不輸出帳號。
 */
export async function findMigrationBlockers(
  client: Queryable,
): Promise<string[]> {
  const blockers: string[] = [];

  if (await exists(client, 'public._prisma_migrations')) {
    const { rows } = await client.query<{ name: string }>(
      `SELECT migration_name AS name FROM public._prisma_migrations
       WHERE finished_at IS NULL AND rolled_back_at IS NULL
       ORDER BY started_at`,
    );
    blockers.push(
      ...rows.map(({ name }) => `Migration 曾經失敗且尚未回復：${name}`),
    );
  }

  if (await exists(client, 'public.members')) {
    const incompatible = await client.query<{
      id: string;
      invalid: boolean;
      uppercase: boolean;
    }>(
      `SELECT member_id AS id, invalid, uppercase
       FROM public.members, LATERAL (
         SELECT NOT ((account COLLATE "C") ~ '^[!-~]+$') AS invalid,
                account <> lower(account COLLATE "C") AS uppercase
       ) AS checked
       WHERE invalid OR uppercase
       ORDER BY member_id`,
    );
    blockers.push(
      ...incompatible.rows.map(({ id, invalid, uppercase }) => {
        const reasons = [
          ...(invalid ? ['空白、控制字元、非 ASCII 或空字串'] : []),
          ...(uppercase ? ['大寫'] : []),
        ];
        return `會員帳號未正規化（${reasons.join('、')}）：member_id ${id}`;
      }),
    );

    const duplicates = await client.query<{ ids: string[] }>(
      `SELECT array_agg(member_id::text ORDER BY member_id) AS ids
       FROM public.members
       GROUP BY lower(btrim(account) COLLATE "C")
       HAVING count(*) > 1
       ORDER BY 1`,
    );
    blockers.push(
      ...duplicates.rows.map(
        ({ ids }) => `正規化後帳號重複：member_id ${ids.join('、')}`,
      ),
    );
  }
  return blockers;
}

/** 某一時間點的資料庫結構、角色與 Migration 紀錄，用於比較套用前後。 */
export interface DatabaseSnapshot {
  columns: string[];
  constraints: string[];
  indexes: string[];
  roles: string[];
  migrations: string[];
  rowCounts: string[];
}

export async function readDatabaseSnapshot(
  client: Queryable,
): Promise<DatabaseSnapshot> {
  const read = async (sql: string, values: string[] = []) =>
    (await client.query<{ line: string }>(sql, values)).rows.map(
      ({ line }) => line,
    );

  const tables = await read(
    `SELECT relname AS line FROM pg_catalog.pg_class
     WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'
     ORDER BY 1`,
  );
  const rowCounts: string[] = [];
  for (const table of tables) {
    rowCounts.push(
      // 名稱做為識別字時跳脫，做為顯示文字時使用參數
      ...(await read(
        `SELECT $1::text || '=' || count(*) AS line
         FROM public.${escapeIdentifier(table)}`,
        [table],
      )),
    );
  }

  return {
    columns: await read(
      `SELECT concat_ws(' ', table_name || '.' || column_name, data_type,
                character_maximum_length, 'nullable=' || is_nullable,
                'default=' || column_default) AS line
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, ordinal_position`,
    ),
    constraints: await read(
      `SELECT concat_ws(' ', t.relname, c.conname, 'type=' || c.contype::text,
                'validated=' || c.convalidated::text, pg_get_constraintdef(c.oid)) AS line
       FROM pg_catalog.pg_constraint c
       JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
       WHERE t.relnamespace = 'public'::regnamespace
       ORDER BY 1`,
    ),
    indexes: await read(
      `SELECT concat_ws(' ', pg_get_indexdef(x.indexrelid),
                'unique=' || x.indisunique::text, 'valid=' || x.indisvalid::text,
                'ready=' || x.indisready::text) AS line
       FROM pg_catalog.pg_index x
       JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
       WHERE t.relnamespace = 'public'::regnamespace
       ORDER BY 1`,
    ),
    roles: tables.includes('roles')
      ? await read('SELECT code AS line FROM public.roles ORDER BY code')
      : [],
    migrations: tables.includes('_prisma_migrations')
      ? await read(
          `SELECT concat_ws(' ', migration_name,
                    CASE WHEN rolled_back_at IS NOT NULL THEN '已回復'
                         WHEN finished_at IS NOT NULL THEN '已套用'
                         ELSE '失敗' END) AS line
           FROM public._prisma_migrations ORDER BY started_at, id`,
        )
      : [],
    rowCounts,
  };
}
