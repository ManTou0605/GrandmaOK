import type { Client } from 'pg';

/**
 * 定義文字取自 PostgreSQL 17 的 pg_get_constraintdef() 與 pg_get_indexdef()。
 * 升級 PostgreSQL 主要版本時，必須重新確認這些預期值。
 */
export const EXPECTED_CHECKS = [
  {
    name: 'members_account_normalized_ck',
    table: 'public.members',
    definition:
      `CHECK (((((account)::text COLLATE "C") ~ '^[!-~]+$'::text) AND ` +
      `((account)::text = lower(((account)::text COLLATE "C")))))`,
  },
  {
    name: 'members_status_ck',
    table: 'public.members',
    definition:
      "CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, " +
      "'DISABLED'::character varying])::text[])))",
  },
  {
    name: 'role_applications_review_ck',
    table: 'public.role_applications',
    definition:
      "CHECK (((((status)::text = 'PENDING'::text) AND (reviewed_at IS NULL) " +
      'AND (reviewed_by IS NULL) AND (rejection_reason IS NULL)) ' +
      "OR (((status)::text = 'APPROVED'::text) AND (reviewed_at IS NOT NULL) " +
      'AND (reviewed_by IS NOT NULL) AND (rejection_reason IS NULL)) ' +
      "OR (((status)::text = 'REJECTED'::text) AND (reviewed_at IS NOT NULL) " +
      'AND (reviewed_by IS NOT NULL) AND (rejection_reason IS NOT NULL) ' +
      "AND (btrim(rejection_reason) <> ''::text))))",
  },
  {
    name: 'role_applications_review_time_ck',
    table: 'public.role_applications',
    definition:
      'CHECK (((reviewed_at IS NULL) OR (reviewed_at >= submitted_at)))',
  },
  {
    name: 'role_applications_type_ck',
    table: 'public.role_applications',
    definition:
      "CHECK (((application_type)::text = ANY ((ARRAY['CREATE_NEW'::character varying, " +
      "'MANAGE_EXISTING'::character varying])::text[])))",
  },
  {
    name: 'role_grants_status_revocation_ck',
    table: 'public.role_grants',
    definition:
      "CHECK (((((status)::text = 'ACTIVE'::text) AND (revoked_at IS NULL)) " +
      "OR (((status)::text = 'REVOKED'::text) AND (revoked_at IS NOT NULL) " +
      'AND (revoked_at >= granted_at))))',
  },
] as const;

export const EXPECTED_INDEXES = [
  {
    name: 'members_account_key',
    table: 'public.members',
    columns: ['account'],
    predicate: null,
    definition:
      'CREATE UNIQUE INDEX members_account_key ON public.members USING btree (account)',
  },
  {
    name: 'role_grants_active_member_role_uq',
    table: 'public.role_grants',
    columns: ['member_id', 'role_id'],
    predicate: "((status)::text = 'ACTIVE'::text)",
    definition:
      'CREATE UNIQUE INDEX role_grants_active_member_role_uq ON public.role_grants ' +
      "USING btree (member_id, role_id) WHERE ((status)::text = 'ACTIVE'::text)",
  },
] as const;

const EXPECTED_ROLES = ['ADMIN', 'ORGANIZER', 'PLAYER', 'VENUE_MANAGER'];

export interface ConstraintRow {
  name: string;
  /** 含 Schema 的資料表名稱；不屬於資料表的約束為 null。 */
  table: string | null;
  /** pg_constraint.contype，CHECK 為 c。 */
  type: string;
  validated: boolean;
  definition: string;
}

export interface IndexRow {
  name: string;
  /** 含 Schema 的資料表名稱；索引與資料表必定屬於同一個 Schema。 */
  table: string;
  columns: string[];
  unique: boolean;
  valid: boolean;
  ready: boolean;
  predicate: string | null;
  definition: string;
}

/** 找不到預期的物件時，區分「不存在」與「建立在其他位置」。 */
function describeMissing(
  label: string,
  expectedTable: string,
  rows: { table: string | null }[],
): string {
  return rows.length === 0
    ? `${label}：不存在`
    : `${label}：歸屬錯誤，應屬於 ${expectedTable}，實際為 ${rows
        .map((row) => row.table ?? '非資料表')
        .join('、')}`;
}

/** rows 為所有 Schema 中同名的約束；約束名稱只在同一張資料表內唯一。 */
export function findCheckProblems(rows: readonly ConstraintRow[]): string[] {
  return EXPECTED_CHECKS.flatMap((expected) => {
    const label = `CHECK Constraint ${expected.name}`;
    const sameName = rows.filter((row) => row.name === expected.name);
    const actual = sameName.find((row) => row.table === expected.table);

    if (!actual) {
      return [describeMissing(label, expected.table, sameName)];
    }
    if (actual.type !== 'c') {
      return [`${label}：類型錯誤，應為 CHECK（c），實際為 ${actual.type}`];
    }

    const problems: string[] = [];
    // 未完成驗證時，PostgreSQL 會在定義後加上 NOT VALID，另外回報，不視為定義不同
    const definition = actual.validated
      ? actual.definition
      : actual.definition.replace(/ NOT VALID$/, '');
    if (definition !== expected.definition) {
      problems.push(`${label}：定義不同，實際為 ${definition}`);
    }
    if (!actual.validated) {
      problems.push(`${label}：尚未驗證既有資料（NOT VALID）`);
    }
    return problems;
  });
}

/** rows 為所有 Schema 中同名的索引。 */
export function findIndexProblems(rows: readonly IndexRow[]): string[] {
  return EXPECTED_INDEXES.flatMap((expected) => {
    const label = `Unique Index ${expected.name}`;
    const sameName = rows.filter((row) => row.name === expected.name);
    const actual = sameName.find((row) => row.table === expected.table);

    if (!actual) {
      return [describeMissing(label, expected.table, sameName)];
    }

    const problems: string[] = [];
    if (actual.columns.join() !== expected.columns.join()) {
      problems.push(`${label}：欄位不同，實際為 ${actual.columns.join(', ')}`);
    }
    if (!actual.unique) {
      problems.push(`${label}：不是 UNIQUE（indisunique）`);
    }
    if (!actual.valid) {
      problems.push(`${label}：無效（indisvalid）`);
    }
    if (!actual.ready) {
      problems.push(`${label}：尚未就緒（indisready）`);
    }
    if (actual.predicate !== expected.predicate) {
      problems.push(
        `${label}：Partial Index 條件不同，實際為 ${actual.predicate ?? '無條件'}`,
      );
    }
    if (actual.definition !== expected.definition) {
      problems.push(`${label}：完整定義不同，實際為 ${actual.definition}`);
    }
    return problems;
  });
}

export function findRoleProblems(codes: readonly string[]): string[] {
  return [
    ...EXPECTED_ROLES.filter((code) => !codes.includes(code)).map(
      (code) => `缺少角色 Seed：${code}`,
    ),
    ...codes
      .filter((code) => !EXPECTED_ROLES.includes(code))
      .map((code) => `非預期的角色：${code}`),
  ];
}

/** 回傳所有不符合的項目；空陣列代表約束、索引與角色 Seed 都正確。 */
export async function findSchemaProblems(
  client: Pick<Client, 'query'>,
): Promise<string[]> {
  // 不限定 Schema 與類型，才能區分「不存在」與「建立在錯誤位置」
  const constraints = await client.query<ConstraintRow>(
    `SELECT c.conname AS "name",
            n.nspname || '.' || t.relname AS "table",
            c.contype::text AS "type",
            c.convalidated AS "validated",
            pg_get_constraintdef(c.oid) AS "definition"
     FROM pg_catalog.pg_constraint c
     LEFT JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
     LEFT JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE c.conname = ANY($1::text[])
     ORDER BY 1, 2`,
    [EXPECTED_CHECKS.map(({ name }) => name)],
  );
  const indexes = await client.query<IndexRow>(
    `SELECT i.relname AS "name",
            n.nspname || '.' || t.relname AS "table",
            ARRAY(
              SELECT pg_get_indexdef(x.indexrelid, k, false)
              FROM generate_series(1, x.indnkeyatts) AS k ORDER BY k
            ) AS "columns",
            x.indisunique AS "unique",
            x.indisvalid AS "valid",
            x.indisready AS "ready",
            pg_get_expr(x.indpred, x.indrelid) AS "predicate",
            pg_get_indexdef(x.indexrelid) AS "definition"
     FROM pg_catalog.pg_index x
     JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
     JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE i.relname = ANY($1::text[])
     ORDER BY 1, 3`,
    [EXPECTED_INDEXES.map(({ name }) => name)],
  );
  const roles = await client.query<{ code: string }>(
    'SELECT code FROM public.roles ORDER BY code',
  );

  return [
    ...findCheckProblems(constraints.rows),
    ...findIndexProblems(indexes.rows),
    ...findRoleProblems(roles.rows.map((row) => row.code)),
  ];
}
