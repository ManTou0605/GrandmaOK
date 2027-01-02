import type { Server } from 'node:http';
import {
  Body,
  type CanActivate,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import argon2 from 'argon2';
import { IsInt } from 'class-validator';
import type { Client } from 'pg';
import request from 'supertest';
import { AuthService } from './../src/auth/auth.service';
import { PrismaService } from './../src/prisma/prisma.service';
import { captureOutput } from './utils/output-capture';
import { createApp, ENABLED } from './utils/registration-app';
import { RegistrationData } from './utils/registration-data';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const PATH = '/api/v1/auth/register';
const HEALTH = '/api/v1/health';
const PROBE = '/api/v1/test-probe';
const SECRET = 'FAKE_SECRET';
const UUID = /^[0-9a-f-]{36}$/;

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: { field: string; reasons: string[] }[];
  };
}

class ProbeDto {
  @IsInt()
  page!: number;
}

/** 固定拒絕的 Guard，只用來確認框架自動產生的 403。 */
class DenyGuard implements CanActivate {
  canActivate(): boolean {
    return false;
  }
}

/** 測試專用的路由，不存在於正式程式。 */
@Controller('test-probe')
class ProbeController {
  @Get('status/:status')
  fail(@Param('status') status: string): never {
    throw new HttpException({ message: SECRET, [SECRET]: SECRET }, +status, {
      cause: new Error(SECRET),
    });
  }

  @Get('denied')
  @UseGuards(DenyGuard)
  denied(): string {
    return SECRET;
  }

  @Post('dto')
  dto(@Body() body: ProbeDto): object {
    return body;
  }
}

describe('HTTP contract (e2e)', () => {
  let client: Client;
  let data: RegistrationData;
  let app: NestExpressApplication<Server>;
  let output: ReturnType<typeof captureOutput>;
  let before: number[];

  beforeAll(async () => {
    ({ client } = await connectVerifiedTestDatabase());
    data = new RegistrationData(client);
    app = await createApp({ ...ENABLED, REGISTER_THROTTLE_LIMIT: '1000' }, [
      ProbeController,
    ]);
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  beforeEach(async () => {
    before = await data.countAll();
    output = captureOutput();
  });

  afterEach(async () => {
    const log = output.read();
    output.restore();
    jest.restoreAllMocks();
    await data.cleanup();
    expect(await data.countAll()).toEqual(before);
    expect(log).not.toContain(SECRET);
  });

  const post = (
    path: string,
    body: string,
    headers: Record<string, string> = {},
  ) =>
    request(app.getHttpServer())
      .post(path)
      .set({ 'Content-Type': 'application/json', ...headers })
      .send(body);

  const errorOf = (response: { body: unknown }) =>
    (response.body as ErrorBody).error;

  describe('CR-019 raw field allowlist', () => {
    /** 以文字組成 JSON，__proto__ 才會是一般欄位。 */
    const withField = (field: string, values: object = {}) =>
      JSON.stringify({
        account: data.createAccount(),
        password: `${SECRET} correct horse`,
        name: '王小明',
        ...values,
      }).replace('{', `{${JSON.stringify(field)}:"${SECRET}_VALUE",`);

    function spyOnWork() {
      const prisma = app.get(PrismaService);
      return [
        jest.spyOn(app.get(AuthService), 'register'),
        jest.spyOn(prisma.member, 'findUnique'),
        jest.spyOn(argon2, 'hash'),
        jest.spyOn(prisma, '$transaction'),
      ];
    }

    it.each([
      '__proto__',
      'constructor',
      'prototype',
      'toString',
      'valueOf',
      'hasOwnProperty',
      'isPrototypeOf',
      'propertyIsEnumerable',
      'toLocaleString',
      '__defineGetter__',
      `${SECRET}_FIELD`,
      'role',
      'roles',
      'roleId',
      'status',
      'memberId',
      'passwordHash',
    ])('should reject "%s" before any work', async (field) => {
      const work = spyOnWork();

      const response = await post(PATH, withField(field));

      expect(response.status).toBe(400);
      expect(errorOf(response)).toEqual({
        code: 'VALIDATION_ERROR',
        message: '輸入資料不正確',
        details: [{ field: 'body', reasons: ['包含未定義的欄位'] }],
      });
      for (const spy of work) {
        expect(spy).not.toHaveBeenCalled();
      }
      expect(await data.countAll()).toEqual(before);

      const headers = JSON.stringify(response.headers);
      expect(response.text + headers).not.toContain(SECRET);
      expect(output.read()).toMatch(
        /^.*WARN \[HTTP\] POST \/api\/v1\/auth\/register 400 VALIDATION_ERROR requestId=[0-9a-f-]{36}\s*$/,
      );
      expect(output.read()).not.toContain(field);
    });

    it('should reach every step when all fields are defined', async () => {
      const work = spyOnWork();
      const body = withField('name').replace(`${SECRET}_VALUE`, '王小明');

      expect((await post(PATH, body)).status).toBe(201);
      // 確認上面的「沒有被呼叫」不是因為監看失效
      for (const spy of work) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    });

    it('should report every invalid field together with body', async () => {
      const body = withField('toString', { account: 'x', name: '' });
      const { details } = errorOf(await post(PATH, body));
      expect(details?.map(({ field }) => field)).toEqual([
        'account',
        'name',
        'body',
      ]);
    });

    it('should use the fields of each DTO', async () => {
      const path = `${PROBE}/dto`;
      const accepted = await post(path, '{"page":1}');
      expect([accepted.status, accepted.body]).toEqual([201, { page: 1 }]);
      for (const field of ['account', 'valueOf', 'prototype']) {
        const response = await post(path, `{"page":1,"${field}":1}`);
        expect(response.status).toBe(400);
        expect(errorOf(response).details).toEqual([
          { field: 'body', reasons: ['包含未定義的欄位'] },
        ]);
      }
    });
  });

  describe('CR-020 HTTP status', () => {
    const get = (path: string) => request(app.getHttpServer()).get(path);

    it.each([401, 403, 405, 409, 410, 415, 422])(
      'should keep the framework status %i',
      async (status) => {
        const response = await get(`${PROBE}/status/${status}?q=${SECRET}`);

        expect(response.status).toBe(status);
        expect(response.body).toEqual({
          success: false,
          error: { code: 'BAD_REQUEST', message: '無法處理此請求' },
          path: 'unknown',
          timestamp: expect.any(String) as string,
        });
        const requestId = response.headers['x-request-id'];
        expect(requestId).toMatch(UUID);
        expect(output.read()).toContain(
          `[HTTP] GET unknown ${status} BAD_REQUEST requestId=${requestId}`,
        );
        expect(JSON.stringify(response.headers)).not.toContain(SECRET);
      },
    );

    it.each([
      [400, 'BAD_REQUEST'],
      [404, 'NOT_FOUND'],
      [413, 'PAYLOAD_TOO_LARGE'],
      [429, 'TOO_MANY_REQUESTS'],
    ])('should keep the approved code of %i', async (status, code) => {
      const response = await get(`${PROBE}/status/${status}`);
      expect([response.status, errorOf(response).code]).toEqual([status, code]);
      expect(response.text).not.toContain(SECRET);
    });

    it('should return 403 when a guard denies the request', async () => {
      const response = await get(`${PROBE}/denied`);
      expect(response.status).toBe(403);
      expect(response.text).not.toContain(SECRET);
    });

    it.each([
      ['content-encoding', SECRET],
      ['content-type', `application/json; charset=${SECRET}`],
    ])(
      'should return 400 for an unsupported %s only on the registration API',
      async (header, value) => {
        for (const [path, status] of [
          [PATH, 400],
          [HEALTH, 415],
          [`${PROBE}/dto`, 415],
        ] as const) {
          const response = await post(path, '{}', { [header]: value });
          expect([path, response.status]).toEqual([path, status]);
          expect(errorOf(response).code).toBe('BAD_REQUEST');
          expect(response.text).not.toContain(SECRET);
        }
      },
    );

    it.each([PATH, `${PROBE}/dto`])(
      'should keep 400 and 413 for an invalid or large body on %s',
      async (path) => {
        const invalid = await post(path, `{"${SECRET}`);
        expect([invalid.status, errorOf(invalid).code]).toEqual([
          400,
          'BAD_REQUEST',
        ]);
        const large = await post(path, `{"name":"${'x'.repeat(20_000)}"}`);
        expect([large.status, errorOf(large).code]).toEqual([
          413,
          'PAYLOAD_TOO_LARGE',
        ]);
      },
    );
  });
});
