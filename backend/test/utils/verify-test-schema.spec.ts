import {
  type ConstraintRow,
  EXPECTED_CHECKS,
  EXPECTED_INDEXES,
  findCheckProblems,
  findIndexProblems,
  findRoleProblems,
  type IndexRow,
} from './verify-test-schema';

/**
 * 以模擬的 Catalog 查詢結果測試判斷邏輯，不連線資料庫。
 * 真實資料庫的情境在 schema-verification.e2e-spec.ts 與 migration-lifecycle.db-spec.ts。
 */
const ACCOUNT_CHECK = 'members_account_normalized_ck';
const PARTIAL_INDEX = 'role_grants_active_member_role_uq';

function createChecks(
  change: Partial<ConstraintRow> = {},
  name: string = ACCOUNT_CHECK,
): ConstraintRow[] {
  return EXPECTED_CHECKS.map((check) => ({
    ...check,
    type: 'c',
    validated: true,
    ...(check.name === name ? change : {}),
  }));
}

function createIndexes(
  change: Partial<IndexRow> = {},
  name: string = PARTIAL_INDEX,
): IndexRow[] {
  return EXPECTED_INDEXES.map((index) => ({
    ...index,
    columns: [...index.columns],
    unique: true,
    valid: true,
    ready: true,
    ...(index.name === name ? change : {}),
  }));
}

describe('findCheckProblems', () => {
  it('should accept the expected constraints', () => {
    expect(EXPECTED_CHECKS).toHaveLength(6);
    expect(findCheckProblems(createChecks())).toEqual([]);
  });

  it.each(EXPECTED_CHECKS.map(({ name }) => name))(
    'should report %s when it is missing',
    (name) => {
      const rows = createChecks().filter((row) => row.name !== name);

      expect(findCheckProblems(rows)).toEqual([
        `CHECK Constraint ${name}：不存在`,
      ]);
    },
  );

  it.each<[string, Partial<ConstraintRow>, string[]]>([
    [
      'a different definition',
      { definition: 'CHECK (true)' },
      ['定義不同，實際為 CHECK (true)'],
    ],
    [
      'another table',
      { table: 'public.clubs' },
      ['歸屬錯誤，應屬於 public.members，實際為 public.clubs'],
    ],
    [
      'another schema',
      { table: 'other.members' },
      ['歸屬錯誤，應屬於 public.members，實際為 other.members'],
    ],
    [
      'no table',
      { table: null },
      ['歸屬錯誤，應屬於 public.members，實際為 非資料表'],
    ],
    ['another type', { type: 'u' }, ['類型錯誤，應為 CHECK（c），實際為 u']],
    [
      'an unvalidated constraint',
      {
        validated: false,
        definition: `${EXPECTED_CHECKS[0].definition} NOT VALID`,
      },
      ['尚未驗證既有資料（NOT VALID）'],
    ],
    [
      'an unvalidated constraint with a different definition',
      { validated: false, definition: 'CHECK (true) NOT VALID' },
      ['定義不同，實際為 CHECK (true)', '尚未驗證既有資料（NOT VALID）'],
    ],
  ])('should report %s', (_name, change, problems) => {
    expect(findCheckProblems(createChecks(change))).toEqual(
      problems.map(
        (problem) => `CHECK Constraint ${ACCOUNT_CHECK}：${problem}`,
      ),
    );
  });

  it('should use the expected table when other tables reuse the name', () => {
    const rows = [
      ...createChecks({ table: 'public.clubs', definition: 'CHECK (true)' }),
      ...createChecks(),
    ];

    expect(findCheckProblems(rows)).toEqual([]);
  });
});

describe('findIndexProblems', () => {
  it('should accept the expected indexes', () => {
    expect(findIndexProblems(createIndexes())).toEqual([]);
  });

  it.each(EXPECTED_INDEXES.map(({ name }) => name))(
    'should report every problem of %s separately',
    (name) => {
      const report = (change: Partial<IndexRow>) =>
        findIndexProblems(createIndexes(change, name));
      const label = `Unique Index ${name}`;

      expect(
        findIndexProblems(createIndexes().filter((row) => row.name !== name)),
      ).toEqual([`${label}：不存在`]);
      expect(report({ unique: false })).toEqual([
        `${label}：不是 UNIQUE（indisunique）`,
      ]);
      expect(report({ valid: false })).toEqual([
        `${label}：無效（indisvalid）`,
      ]);
      expect(report({ ready: false })).toEqual([
        `${label}：尚未就緒（indisready）`,
      ]);
      expect(report({ columns: ['status'] })).toEqual([
        `${label}：欄位不同，實際為 status`,
      ]);
      expect(report({ predicate: '(false)' })).toEqual([
        `${label}：Partial Index 條件不同，實際為 (false)`,
      ]);
      expect(report({ definition: 'X' })).toEqual([
        `${label}：完整定義不同，實際為 X`,
      ]);
      expect(report({ table: 'other.members' })).toEqual([
        expect.stringContaining('歸屬錯誤') as string,
      ]);
    },
  );

  it('should reject a composite unique index without the ACTIVE predicate', () => {
    expect(findIndexProblems(createIndexes({ predicate: null }))).toEqual([
      `Unique Index ${PARTIAL_INDEX}：Partial Index 條件不同，實際為 無條件`,
    ]);
  });
});

describe('findRoleProblems', () => {
  it('should require exactly the four role seeds', () => {
    const roles = ['ADMIN', 'ORGANIZER', 'PLAYER', 'VENUE_MANAGER'];

    expect(findRoleProblems(roles)).toEqual([]);
    expect(findRoleProblems([...roles.slice(1), 'OWNER'])).toEqual([
      '缺少角色 Seed：ADMIN',
      '非預期的角色：OWNER',
    ]);
  });
});
