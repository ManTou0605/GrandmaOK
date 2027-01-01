import type { Client } from 'pg';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';
import {
  EXPECTED_CHECKS,
  EXPECTED_INDEXES,
  findSchemaProblems,
} from './utils/verify-test-schema';

const ACCOUNT_CHECK = 'members_account_normalized_ck';
const ACCOUNT_INDEX = 'members_account_key';
const PARTIAL_INDEX = 'role_grants_active_member_role_uq';

/**
 * PostgreSQL 重新解析 IN 的定義文字後，產生的文字會改變，因此使用 Migration 的原始寫法。
 */
const ORIGINAL_SQL: Record<string, string> = {
  members_status_ck: `CHECK ("status" IN ('ACTIVE', 'DISABLED'))`,
  role_applications_type_ck: `CHECK ("application_type" IN ('CREATE_NEW', 'MANAGE_EXISTING'))`,
};

/**
 * CR-016：在測試資料庫真的改變結構，確認驗證程式會回報。
 * 所有 DDL 都在 Transaction 中執行並復原。
 */
describe('Schema verification (e2e)', () => {
  let client: Client;

  beforeAll(async () => {
    ({ client } = await connectVerifiedTestDatabase());
  });

  beforeEach(() => client.query('BEGIN'));

  afterEach(async () => {
    await client.query('ROLLBACK');
    expect(await findSchemaProblems(client)).toEqual([]);
  });

  afterAll(() => client.end());

  describe.each(EXPECTED_CHECKS.map(({ name, table }) => ({ name, table })))(
    'CHECK $name',
    ({ name, table }) => {
      const label = `CHECK Constraint ${name}`;
      let definition: string;

      beforeEach(async () => {
        const { rows } = await client.query<{ definition: string }>(
          `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
           WHERE conname = $1 AND conrelid = $2::regclass`,
          [name, table],
        );
        definition = ORIGINAL_SQL[name] ?? rows[0].definition;
        await client.query(`ALTER TABLE ${table} DROP CONSTRAINT ${name}`);
      });

      it('should report a missing constraint', async () => {
        expect(await findSchemaProblems(client)).toEqual([`${label}：不存在`]);
      });

      it('should report the same name with another definition', async () => {
        await client.query(
          `ALTER TABLE ${table} ADD CONSTRAINT ${name} CHECK (true)`,
        );

        expect(await findSchemaProblems(client)).toEqual([
          `${label}：定義不同，實際為 CHECK (true)`,
        ]);
      });

      it('should report a constraint on another table', async () => {
        await client.query(
          `ALTER TABLE public.clubs ADD CONSTRAINT ${name} CHECK (true)`,
        );

        expect(await findSchemaProblems(client)).toEqual([
          `${label}：歸屬錯誤，應屬於 ${table}，實際為 public.clubs`,
        ]);
      });

      it('should report a NOT VALID constraint', async () => {
        await client.query(
          `ALTER TABLE ${table} ADD CONSTRAINT ${name} ${definition} NOT VALID`,
        );

        expect(await findSchemaProblems(client)).toEqual([
          `${label}：尚未驗證既有資料（NOT VALID）`,
        ]);
      });
    },
  );

  it('should report a weaker account CHECK', async () => {
    // 只拒絕大寫，遺漏空白與非 ASCII
    await client.query(
      `ALTER TABLE public.members DROP CONSTRAINT ${ACCOUNT_CHECK},
       ADD CONSTRAINT ${ACCOUNT_CHECK} CHECK (account = lower(account))`,
    );

    expect(await findSchemaProblems(client)).toEqual([
      expect.stringContaining(`${ACCOUNT_CHECK}：定義不同`) as string,
    ]);
  });

  it('should report an account CHECK in another schema', async () => {
    await client.query(
      `ALTER TABLE public.members DROP CONSTRAINT ${ACCOUNT_CHECK};
       CREATE SCHEMA other;
       CREATE TABLE other.members (LIKE public.members);
       ALTER TABLE other.members ADD CONSTRAINT ${ACCOUNT_CHECK} CHECK (true);`,
    );

    expect(await findSchemaProblems(client)).toEqual([
      `CHECK Constraint ${ACCOUNT_CHECK}：歸屬錯誤，應屬於 public.members，實際為 other.members`,
    ]);
  });

  it('should report another constraint type with the same name', async () => {
    await client.query(
      `ALTER TABLE public.members DROP CONSTRAINT ${ACCOUNT_CHECK},
       ADD CONSTRAINT ${ACCOUNT_CHECK} UNIQUE (member_id)`,
    );

    expect(await findSchemaProblems(client)).toEqual([
      `CHECK Constraint ${ACCOUNT_CHECK}：類型錯誤，應為 CHECK（c），實際為 u`,
    ]);
  });

  it.each(EXPECTED_INDEXES.map(({ name }) => name))(
    'should report the missing index %s',
    async (name) => {
      await client.query(`DROP INDEX public.${name}`);

      expect(await findSchemaProblems(client)).toEqual([
        `Unique Index ${name}：不存在`,
      ]);
    },
  );

  // 每項都先移除原索引，再以相同名稱建立錯誤的索引
  it.each<[string, string, string, string[]]>([
    [
      'a non-unique account index',
      ACCOUNT_INDEX,
      `CREATE INDEX ${ACCOUNT_INDEX} ON public.members (account)`,
      ['不是 UNIQUE', '完整定義不同'],
    ],
    [
      'an account index on another column',
      ACCOUNT_INDEX,
      `CREATE UNIQUE INDEX ${ACCOUNT_INDEX} ON public.members (member_id)`,
      ['欄位不同，實際為 member_id', '完整定義不同'],
    ],
    [
      'an account index on an expression',
      ACCOUNT_INDEX,
      `CREATE UNIQUE INDEX ${ACCOUNT_INDEX} ON public.members (lower(account))`,
      ['欄位不同', '完整定義不同'],
    ],
    [
      'an account index on another table',
      ACCOUNT_INDEX,
      `CREATE UNIQUE INDEX ${ACCOUNT_INDEX} ON public.clubs (club_id)`,
      ['歸屬錯誤，應屬於 public.members，實際為 public.clubs'],
    ],
    [
      'a partial account index',
      ACCOUNT_INDEX,
      `CREATE UNIQUE INDEX ${ACCOUNT_INDEX} ON public.members (account)
       WHERE status = 'ACTIVE'`,
      ['Partial Index 條件不同', '完整定義不同'],
    ],
    [
      'another partial predicate',
      PARTIAL_INDEX,
      `CREATE UNIQUE INDEX ${PARTIAL_INDEX} ON public.role_grants (member_id, role_id)
       WHERE status = 'REVOKED'`,
      ['Partial Index 條件不同', '完整定義不同'],
    ],
    [
      'a composite unique index without the predicate',
      PARTIAL_INDEX,
      `CREATE UNIQUE INDEX ${PARTIAL_INDEX} ON public.role_grants (member_id, role_id)`,
      ['Partial Index 條件不同，實際為 無條件', '完整定義不同'],
    ],
    [
      'a non-unique partial index',
      PARTIAL_INDEX,
      `CREATE INDEX ${PARTIAL_INDEX} ON public.role_grants (member_id, role_id)
       WHERE status = 'ACTIVE'`,
      ['不是 UNIQUE', '完整定義不同'],
    ],
    [
      'a partial index with fewer columns',
      PARTIAL_INDEX,
      `CREATE UNIQUE INDEX ${PARTIAL_INDEX} ON public.role_grants (member_id)
       WHERE status = 'ACTIVE'`,
      ['欄位不同，實際為 member_id', '完整定義不同'],
    ],
  ])('should report %s', async (_name, index, sql, problems) => {
    await client.query(`DROP INDEX public.${index}`);
    await client.query(sql);

    expect(await findSchemaProblems(client)).toEqual(
      problems.map(
        (problem) =>
          expect.stringContaining(
            `Unique Index ${index}：${problem}`,
          ) as string,
      ),
    );
  });

  it('should report a renamed role seed', async () => {
    await client.query(
      `UPDATE public.roles SET code = 'OWNER' WHERE code = 'ADMIN'`,
    );

    expect(await findSchemaProblems(client)).toEqual([
      '缺少角色 Seed：ADMIN',
      '非預期的角色：OWNER',
    ]);
  });
});
