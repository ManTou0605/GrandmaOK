import type { Client } from 'pg';
import { findMigrationBlockers } from './utils/check-migration-readiness';
import { cleanupTestData, TestRun } from './utils/db-cleaner';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const CHECK_VIOLATION = {
  code: '23514',
  schema: 'public',
  table: 'members',
  constraint: 'members_account_normalized_ck',
};

/** 直接寫入資料庫，不經過任何程式正規化。除 D2 外，所有寫入都在 Transaction 中復原。 */
describe('members.account constraint (e2e)', () => {
  let client: Client;
  let run: TestRun;

  beforeAll(async () => {
    ({ client } = await connectVerifiedTestDatabase());
    run = new TestRun();
  });

  afterAll(() => client.end());

  async function insertMember(account: string | null): Promise<string> {
    const { rows } = await client.query<{ member_id: string }>(
      `INSERT INTO public.members (account, password_hash, name, status)
       VALUES ($1, 'fixture-not-a-hash', 'E2E Fixture', 'ACTIVE')
       RETURNING member_id`,
      [account],
    );
    return rows[0].member_id;
  }

  async function countMembers(): Promise<number> {
    const { rows } = await client.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.members',
    );
    return rows[0].count;
  }

  it('D2 should store a normalized account unchanged', async () => {
    const account = run.createAccount();
    const memberId = await insertMember(account);
    const ids = { memberIds: [memberId], grantIds: [], logIds: [] };
    run.register(ids);

    const { rows } = await client.query<{ account: string }>(
      'SELECT account FROM public.members WHERE member_id = $1',
      [memberId],
    );
    await cleanupTestData(client, run, ids);

    expect(rows).toEqual([{ account }]);
  });

  describe('in a transaction', () => {
    let before: number;

    beforeEach(async () => {
      before = await countMembers();
      await client.query('BEGIN');
    });

    afterEach(async () => {
      await client.query('ROLLBACK');
      expect(await countMembers()).toBe(before);
    });

    /** 執行會失敗的 SQL，並讓外層 Transaction 可以繼續使用。 */
    async function expectRejected(
      action: () => Promise<unknown>,
      expected: object,
    ): Promise<void> {
      await client.query('SAVEPOINT attempt');
      await expect(action()).rejects.toMatchObject(expected);
      await client.query('ROLLBACK TO SAVEPOINT attempt');
    }

    it.each([
      ['lowercase', 'player@example.test'],
      ['dots', 'first.middle.last@mail.example.test'],
      ['plus', 'player+tag@example.test'],
      ['digits and symbols', "0_a-b!#$%&'*/=?^`{|}~@example.test"],
      // 資料庫不檢查 Email 格式，由程式負責
      ['not an email', 'player'],
    ])('D2 should accept %s', async (_name, account) => {
      await expect(insertMember(account)).resolves.toEqual(expect.any(String));
    });

    it('should not merge Gmail aliases', async () => {
      for (const account of [
        'first.last@gmail.com',
        'firstlast@gmail.com',
        'firstlast+tag@gmail.com',
      ]) {
        await insertMember(account);
      }

      expect(await countMembers()).toBe(before + 3);
    });

    it.each([
      ['uppercase local part', 'Player@example.test'],
      ['uppercase domain', 'player@Example.test'],
      ['all uppercase', 'PLAYER@EXAMPLE.TEST'],
      ['leading space', ' player@example.test'],
      ['trailing space', 'player@example.test '],
      ['inner space', 'pla yer@example.test'],
      ['only a space', ' '],
      ['empty string', ''],
      ['tab', 'player\t@example.test'],
      ['leading newline', '\nplayer@example.test'],
      ['trailing newline', 'player@example.test\n'],
      ['valid lines around a newline', 'a@example.test\nb@example.test'],
      ['CRLF', 'player@example.test\r\n'],
      ['Chinese', '球友@example.test'],
      ['full-width letters', 'ｐlayer@example.test'],
      ['full-width at sign', 'player＠example.test'],
      ['full-width space', 'player\u3000@example.test'],
      ['non-breaking space', 'player\u00a0@example.test'],
      ['zero-width space', 'player\u200b@example.test'],
      ['Kelvin sign U+212A', '\u212aelvin@example.test'],
      ['dotted capital I U+0130', '\u0130@example.test'],
      ['é', 'andré@example.test'],
      ['combining accent', 'andre\u0301@example.test'],
      ['emoji', '🏓@example.test'],
    ])('D1 should reject %s', async (_name, account) => {
      await expectRejected(() => insertMember(account), CHECK_VIOLATION);
    });

    it('should accept exactly the visible ASCII characters except A-Z', async () => {
      const accepted: string[] = [];
      for (let code = 1; code <= 0xff; code += 1) {
        const char = String.fromCodePoint(code);
        await client.query('SAVEPOINT attempt');
        try {
          await insertMember(`x${char}x`);
          accepted.push(char);
        } catch (error) {
          expect(error).toMatchObject(CHECK_VIOLATION);
        }
        await client.query('ROLLBACK TO SAVEPOINT attempt');
      }

      expect(accepted.join('')).toBe(
        '!"#$%&\'()*+,-./0123456789:;<=>?@[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~',
      );
    });

    it('should reject NUL before the constraint is evaluated', async () => {
      await expectRejected(() => insertMember('player\0@example.test'), {
        code: '22021',
      });
    });

    it('should reject NULL with the existing NOT NULL constraint', async () => {
      await expectRejected(() => insertMember(null), {
        code: '23502',
        table: 'members',
        column: 'account',
      });
    });

    it('D3 should reject a duplicate account with the UNIQUE index', async () => {
      const account = run.createAccount();
      await insertMember(account);

      await expectRejected(() => insertMember(account), {
        code: '23505',
        table: 'members',
        constraint: 'members_account_key',
      });
      // 大小寫不同的重複帳號由 CHECK 拒絕
      await expectRejected(
        () => insertMember(account.toUpperCase()),
        CHECK_VIOLATION,
      );
    });

    it('should reject updating an account to an invalid value', async () => {
      const account = run.createAccount();
      const memberId = await insertMember(account);
      const update = (value: string | null) =>
        client.query(
          'UPDATE public.members SET account = $1 WHERE member_id = $2',
          [value, memberId],
        );

      for (const invalid of [
        account.toUpperCase(),
        ` ${account}`,
        `${account}\n`,
        '',
        `球友${account}`,
      ]) {
        await expectRejected(() => update(invalid), CHECK_VIOLATION);
      }
      await expectRejected(() => update(null), { code: '23502' });

      const { rows } = await client.query(
        'SELECT account FROM public.members WHERE member_id = $1',
        [memberId],
      );
      expect(rows).toEqual([{ account }]);
      expect((await update(run.createAccount())).rowCount).toBe(1);
    });

    it('should keep the ACTIVE partial unique index behaviour', async () => {
      const memberId = await insertMember(run.createAccount());
      const grant = (status: string) =>
        client.query(
          `INSERT INTO public.role_grants (member_id, role_id, status, revoked_at)
           SELECT $1, role_id, $2::varchar,
                  CASE WHEN $2::varchar = 'REVOKED' THEN now() END
           FROM public.roles WHERE code = 'PLAYER'`,
          [memberId, status],
        );

      // 已撤銷的授權可以重複，有效的授權只能有一筆
      await grant('REVOKED');
      await grant('REVOKED');
      await grant('ACTIVE');
      await expectRejected(() => grant('ACTIVE'), {
        code: '23505',
        constraint: 'role_grants_active_member_role_uq',
      });
    });

    it('should report incompatible and duplicate accounts before a migration', async () => {
      // 模擬尚未套用約束的資料庫，DDL 會隨 Transaction 復原
      await client.query(
        'ALTER TABLE public.members DROP CONSTRAINT members_account_normalized_ck',
      );
      const normal = await insertMember('same@example.test');
      const upper = await insertMember('Same@example.test');
      const space = await insertMember(' same@example.test');
      const unicode = await insertMember('球友@example.test');
      const blockers = await findMigrationBlockers(client);

      expect(blockers).toHaveLength(4);
      expect(blockers).toEqual(
        expect.arrayContaining([
          `會員帳號未正規化（大寫）：member_id ${upper}`,
          `會員帳號未正規化（空白、控制字元、非 ASCII 或空字串）：member_id ${space}`,
          `會員帳號未正規化（空白、控制字元、非 ASCII 或空字串）：member_id ${unicode}`,
          `正規化後帳號重複：member_id ${[normal, upper, space].sort().join('、')}`,
        ]),
      );
      expect(blockers.join()).not.toContain('example.test');
    });
  });
});
