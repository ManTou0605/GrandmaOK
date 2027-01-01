import type { Client } from 'pg';

const REQUIRED_CHECKS = [
  'members_status_ck',
  'role_applications_review_ck',
  'role_applications_review_time_ck',
  'role_applications_type_ck',
  'role_grants_status_revocation_ck',
];

const REQUIRED_INDEXES = {
  members_account_key:
    'CREATE UNIQUE INDEX members_account_key ON public.members USING btree (account)',
  role_grants_active_member_role_uq:
    'CREATE UNIQUE INDEX role_grants_active_member_role_uq ON public.role_grants ' +
    "USING btree (member_id, role_id) WHERE ((status)::text = 'ACTIVE'::text)",
};

const REQUIRED_ROLES = ['ADMIN', 'ORGANIZER', 'PLAYER', 'VENUE_MANAGER'];

/** 回傳所有不符合的項目；空陣列代表約束、索引與角色 Seed 都正確。 */
export async function findSchemaProblems(
  client: Pick<Client, 'query'>,
): Promise<string[]> {
  const checks = await client.query<{ name: string }>(
    `SELECT conname AS name FROM pg_constraint
     WHERE contype = 'c' AND convalidated
       AND connamespace = 'public'::regnamespace`,
  );
  const indexes = await client.query<{ name: string; definition: string }>(
    `SELECT indexname AS name, indexdef AS definition FROM pg_indexes
     WHERE schemaname = 'public'`,
  );
  const roles = await client.query<{ code: string }>('SELECT code FROM roles');

  const checkNames = new Set(checks.rows.map((row) => row.name));
  const definitions = new Map(
    indexes.rows.map((row) => [row.name, row.definition]),
  );
  const roleCodes = new Set(roles.rows.map((row) => row.code));

  return [
    ...REQUIRED_CHECKS.filter((name) => !checkNames.has(name)).map(
      (name) => `缺少 CHECK Constraint：${name}`,
    ),
    ...Object.entries(REQUIRED_INDEXES)
      .filter(([name, definition]) => definitions.get(name) !== definition)
      .map(([name]) => `索引不存在或定義不同：${name}`),
    ...REQUIRED_ROLES.filter((code) => !roleCodes.has(code)).map(
      (code) => `缺少角色 Seed：${code}`,
    ),
  ];
}
