import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import argon2 from 'argon2';
import type { Client } from 'pg';
import request from 'supertest';
import { PrismaService } from './../src/prisma/prisma.service';
import { captureOutput } from './utils/output-capture';
import { createApp, ENABLED } from './utils/registration-app';
import { RegistrationData } from './utils/registration-data';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const PATH = '/api/v1/auth/register';
const PASSWORD = 'FAKE_SECRET correct horse';
const NAME = '王小明';

interface ErrorBody {
  success: boolean;
  error: {
    code: string;
    message: string;
    details?: { field: string; reasons: string[] }[];
  };
  path: string;
  timestamp: string;
}

interface SuccessBody {
  success: boolean;
  message: string;
  data: Record<string, unknown> & { memberId: string; createdAt: string };
  timestamp: string;
}

/** 測試中改寫送往資料庫的資料，讓 PostgreSQL 真正拒絕寫入。 */
type Args = { data: Record<string, unknown> };
type Delegate = Record<string, (args: Args) => unknown>;
type Override = (args: Args, original: (args: Args) => unknown) => unknown;

describe('Member registration (e2e)', () => {
  let client: Client;
  let data: RegistrationData;
  let app: NestExpressApplication<Server>;
  let output: ReturnType<typeof captureOutput>;
  let hash: jest.SpyInstance;
  let before: number[];
  let responses: string;

  beforeAll(async () => {
    ({ client } = await connectVerifiedTestDatabase());
    data = new RegistrationData(client);
  });

  afterAll(() => client.end());

  beforeEach(async () => {
    before = await data.countAll();
    responses = '';
    output = captureOutput();
    hash = jest.spyOn(argon2, 'hash');
    app = await createApp(ENABLED);
  });

  afterEach(async () => {
    const hashes = await Promise.all(
      hash.mock.results.map(({ value }) => value as Promise<string>),
    );
    await app.close();
    const log = output.read();
    output.restore();
    jest.restoreAllMocks();
    await data.cleanup();

    // 每個測試都確認：資料清理完整，且 N13 回應與日誌不含密碼、雜湊或資料庫原始錯誤
    expect(await data.countAll()).toEqual(before);
    for (const secret of [
      'FAKE_SECRET',
      '$argon2id$',
      'violates',
      'Failing row',
      'Prisma.',
      ...hashes,
    ]) {
      expect(responses).not.toContain(secret);
      expect(log).not.toContain(secret);
    }
  });

  async function post(body: unknown) {
    const response = await request(app.getHttpServer())
      .post(PATH)
      .set('Content-Type', 'application/json')
      .send(typeof body === 'string' ? body : JSON.stringify(body));
    responses += response.text + JSON.stringify(response.headers);
    return response;
  }

  const input = (values: Record<string, unknown> = {}) => ({
    account: data.createAccount(),
    password: PASSWORD,
    name: NAME,
    ...values,
  });

  async function expectError(
    body: unknown,
    status: number,
    code: string,
  ): Promise<ErrorBody> {
    const response = await post(body);
    const error = response.body as ErrorBody;
    expect([response.status, error.error.code]).toEqual([status, code]);
    expect(error).toMatchObject({ success: false, path: PATH });
    return error;
  }

  /** 驗證失敗時，只有指定的欄位有問題，且沒有查詢、雜湊或寫入。 */
  async function expectInvalid(body: unknown, fields: string[]) {
    const { error } = await expectError(body, 400, 'VALIDATION_ERROR');
    expect(error.details?.map((detail) => detail.field)).toEqual(fields);
    expect(hash).not.toHaveBeenCalled();
    expect(await data.countAll()).toEqual(before);
  }

  const added = (count: number) => before.map((value) => value + count);

  describe('successful registration', () => {
    it('E1 E2 E8 E9 should write one correct row to each table', async () => {
      const body = input();
      const response = await post({
        ...body,
        account: `  ${body.account.toUpperCase()} `,
        name: ` ${NAME} `,
      });
      const result = response.body as SuccessBody;

      expect(response.status).toBe(201);
      expect(result).toEqual({
        success: true,
        message: '註冊成功',
        data: {
          memberId: expect.any(String) as string,
          account: body.account,
          name: NAME,
          status: 'ACTIVE',
          roles: ['PLAYER'],
          createdAt: expect.any(String) as string,
        },
        timestamp: expect.any(String) as string,
      });
      // 不自動登入
      expect(response.headers).not.toHaveProperty('set-cookie');
      expect(response.headers).not.toHaveProperty('authorization');

      expect(await data.countAll()).toEqual(added(1));
      const { members, grants, logs } = await data.find(body.account);
      const [member] = members;
      expect(member).toMatchObject({
        member_id: result.data.memberId,
        account: body.account,
        name: NAME,
        status: 'ACTIVE',
      });
      expect(member.created_at.toISOString()).toBe(result.data.createdAt);
      expect(member.password_hash).toMatch(
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/,
      );
      await expect(argon2.verify(member.password_hash, PASSWORD)).resolves.toBe(
        true,
      );

      expect(grants).toHaveLength(1);
      expect(grants[0]).toMatchObject({
        member_id: member.member_id,
        role: 'PLAYER',
        status: 'ACTIVE',
        revoked_at: null,
      });
      expect(logs).toEqual([
        {
          log_id: expect.any(String) as string,
          actor_id: member.member_id,
          grant_id: grants[0].grant_id,
          application_id: null,
          action: 'GRANT_DEFAULT_PLAYER',
          reason: 'AUTO_GRANT:SELF_REGISTRATION',
          created_at: grants[0].granted_at,
        },
      ]);
    });

    it('should keep every space of the password', async () => {
      const password = `  ${PASSWORD} `;
      const body = input({ password });
      expect((await post(body)).status).toBe(201);

      const [member] = (await data.find(body.account)).members;
      const verify = (value: string) =>
        argon2.verify(member.password_hash, value);
      await expect(verify(password)).resolves.toBe(true);
      await expect(verify(PASSWORD)).resolves.toBe(false);
    });

    it('should accept the Unicode limits', async () => {
      const body = input({
        password: '🏓'.repeat(128),
        name: '🏓'.repeat(100),
      });
      expect((await post(body)).status).toBe(201);
      expect((await data.find(body.account)).members[0].name).toBe(body.name);
    });

    it('E7 should keep the Health Check unchanged', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Grandma OK API is running',
        version: '1.0.0',
        timestamp: expect.any(String) as string,
      });
    });
  });

  describe('duplicate accounts', () => {
    it('E3 E4 should return 409 and keep the first member', async () => {
      const body = input();
      expect((await post(body)).status).toBe(201);
      const first = await data.find(body.account);
      hash.mockClear();

      for (const account of [
        body.account,
        body.account.toUpperCase(),
        ` ${body.account}\t`,
      ]) {
        await expectError(
          { ...body, account, name: '其他人' },
          409,
          'ACCOUNT_ALREADY_EXISTS',
        );
      }
      expect(hash).not.toHaveBeenCalled();
      expect(await data.find(body.account)).toEqual(first);
      expect(await data.countAll()).toEqual(added(1));
    });

    it.each<[string, (account: string, index: number) => string]>([
      ['E5 the same account', (account) => account],
      [
        'E10 alternating cases',
        (account, i) => (i % 2 ? account.toUpperCase() : account),
      ],
    ])(
      '%s: 10 concurrent requests create one member',
      async (_name, toAccount) => {
        const body = input();
        // 讓所有請求都通過預先查詢，確認最終由資料庫的唯一索引決定
        const { member } = app.get(PrismaService);
        jest.spyOn(member, 'findUnique').mockResolvedValue(null);

        const results = await Promise.all(
          Array.from({ length: 10 }, (_, i) =>
            post({ ...body, account: toAccount(body.account, i) }),
          ),
        );

        expect(results.map((response) => response.status).sort()).toEqual([
          201,
          ...Array<number>(9).fill(409),
        ]);
        for (const response of results.filter((r) => r.status === 409)) {
          expect((response.body as ErrorBody).error.code).toBe(
            'ACCOUNT_ALREADY_EXISTS',
          );
        }
        expect(hash).toHaveBeenCalledTimes(10);
        expect(await data.countAll()).toEqual(added(1));
      },
    );
  });

  describe('rollback', () => {
    /** 改寫 Transaction 內的一項操作，其餘仍由真實的資料庫執行。 */
    function override(model: string, method: string, replace: Override) {
      const prisma = app.get(PrismaService);
      const original = prisma.$transaction.bind(prisma) as (
        run: (tx: object) => Promise<unknown>,
      ) => Promise<unknown>;
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementation((run: (tx: object) => Promise<unknown>) =>
          original((tx) => {
            const delegate = Reflect.get(tx, model) as Delegate;
            const replaced = {
              create: (args: Args) => delegate.create(args),
              [method]: (args: Args) =>
                replace(args, (value) => delegate[method](value)),
            };
            return run(
              new Proxy(tx, {
                get: (target, key) =>
                  key === model
                    ? replaced
                    : (Reflect.get(target, key) as unknown),
              }),
            );
          }),
        );
    }

    const replaceData =
      (values: Record<string, unknown>): Override =>
      (args, original) =>
        original({ ...args, data: { ...args.data, ...values } });

    it.each<[string, string, Record<string, unknown>]>([
      ['E11 members (status CHECK)', 'member', { status: 'INVALID' }],
      ['E11 members (account CHECK)', 'member', { account: 'UPPER@A.TEST' }],
      ['E6 role_grants (foreign key)', 'roleGrant', { roleId: randomUUID() }],
      ['E12 audit_logs (foreign key)', 'auditLog', { grantId: randomUUID() }],
    ])(
      '%s rejected by the database leaves no data',
      async (_name, model, values) => {
        override(model, 'create', replaceData(values));

        const { error } = await expectError(input(), 500, 'INTERNAL_ERROR');
        expect(error.details).toBeUndefined();
        expect(hash).toHaveBeenCalledTimes(1);
        expect(await data.countAll()).toEqual(before);
        expect(output.read()).toContain(
          `POST ${PATH} 500 INTERNAL_ERROR（DATABASE_CONSTRAINT）`,
        );
      },
    );

    it('should not report another unique conflict as a duplicate account', async () => {
      const existing = input();
      expect((await post(existing)).status).toBe(201);
      const [{ member_id: memberId }] = (await data.find(existing.account))
        .members;
      override('member', 'create', replaceData({ memberId }));

      await expectError(input(), 500, 'INTERNAL_ERROR');
      expect(await data.countAll()).toEqual(added(1));
    });

    it('E13 should return ROLE_NOT_CONFIGURED without the PLAYER role', async () => {
      override('role', 'findUnique', () => Promise.resolve(null));

      await expectError(input(), 500, 'ROLE_NOT_CONFIGURED');
      expect(await data.countAll()).toEqual(before);
      const { rows } = await client.query('SELECT code FROM roles');
      expect(rows).toHaveLength(4);
    });
  });

  describe('invalid input', () => {
    it('N1 should reject missing fields', async () => {
      await expectInvalid({}, ['account', 'password', 'name']);
      await expectInvalid(input({ name: undefined }), ['name']);
      await expectInvalid([input()], ['body']);
    });

    it('N2 should reject invalid accounts', async () => {
      for (const account of [
        'not-an-email',
        `${'a'.repeat(250)}@a.test`,
        '\u212Aelvin@example.test',
        '球友@example.test',
        'a b@example.test',
      ]) {
        await expectInvalid(input({ account }), ['account']);
      }
    });

    it('N3 should reject invalid passwords', async () => {
      const account = data.createAccount();
      for (const password of [
        'abcdefg',
        '🏓'.repeat(7),
        'x'.repeat(129),
        'Password123',
        'password\ud83c',
        account.toUpperCase(),
      ]) {
        await expectInvalid(input({ account, password }), ['password']);
      }
    });

    it('N4 should reject invalid names', async () => {
      for (const name of [' ', 'x'.repeat(101), '王\u0000明', '王\udfd3']) {
        await expectInvalid(input({ name }), ['name']);
      }
    });

    it('N5 N10 should reject undefined fields without echoing them', async () => {
      for (const extra of [
        { role: 'ADMIN' },
        { roles: ['ADMIN'] },
        { roleId: randomUUID() },
        { status: 'ACTIVE' },
        { memberId: randomUUID() },
        { passwordHash: 'x' },
        { FAKE_SECRET_FIELD: 1 },
      ]) {
        await expectInvalid(input(extra), ['body']);
      }
      const json = JSON.stringify(input());
      await expectInvalid(json.replace('{', '{"__proto__":{"role":"ADMIN"},'), [
        'body',
      ]);
    });

    it('N6 should reject wrong types', async () => {
      await expectInvalid(
        { account: 1, password: { $ne: null }, name: [NAME] },
        ['account', 'password', 'name'],
      );
    });

    it('N7 should return the common format for invalid JSON', async () => {
      const { error } = await expectError(
        '{"password":"FAKE_SECRET',
        400,
        'BAD_REQUEST',
      );
      expect(error.details).toBeUndefined();
    });

    it('should not accept other content types', async () => {
      const response = await request(app.getHttpServer())
        .post(PATH)
        .type('form')
        .send(input());
      expect(response.status).toBe(400);
      expect(hash).not.toHaveBeenCalled();
    });

    it('N8 should store SQL text as plain text', async () => {
      const name = "'); DROP TABLE members; --";
      await expectInvalid(input({ account: `a'; ${name}@a.test` }), [
        'account',
      ]);

      const body = input({ name });
      expect((await post(body)).status).toBe(201);
      expect((await data.find(body.account)).members[0].name).toBe(name);
    });

    it('N11 should reject a body larger than 16 KB', async () => {
      const createBody = (size: number) => {
        const json = JSON.stringify(input({ name: '' }));
        return json.replace('"name":""', () => {
          const padding = size - json.length;
          return `"name":"${'x'.repeat(padding)}"`;
        });
      };

      expect(createBody(16_384)).toHaveLength(16_384);
      await expectInvalid(createBody(16_384), ['name']);
      await expectError(createBody(16_385), 413, 'PAYLOAD_TOO_LARGE');
      expect(hash).not.toHaveBeenCalled();
    });
  });

  it('CR-008 should use a server-side request ID and a safe route', async () => {
    const forged = 'FAKE_SECRET\nforged';
    const response = await request(app.getHttpServer())
      .post(`${PATH}?token=FAKE_SECRET`)
      .set('X-Request-Id', encodeURIComponent(forged))
      .set('Authorization', 'Bearer FAKE_SECRET')
      .send({});
    responses += response.text + JSON.stringify(response.headers);

    const requestId = response.headers['x-request-id'];
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect((response.body as ErrorBody).path).toBe(PATH);
    expect(output.read()).toContain(
      `[HTTP] POST ${PATH} 400 VALIDATION_ERROR requestId=${requestId}`,
    );

    const unknown = await request(app.getHttpServer())
      .get('/api/v1/FAKE_SECRET?x=FAKE_SECRET')
      .expect(404);
    responses += unknown.text;
    expect(unknown.body).toMatchObject({
      error: { code: 'NOT_FOUND' },
      path: 'unknown',
    });
  });
});
