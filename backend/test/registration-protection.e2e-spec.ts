import { once } from 'node:events';
import { request as httpRequest, type Server } from 'node:http';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import argon2 from 'argon2';
import type { Client } from 'pg';
import request from 'supertest';
import { HashQueue } from './../src/auth/password/hash-queue';
import { PrismaService } from './../src/prisma/prisma.service';
import { captureOutput } from './utils/output-capture';
import { createApp, ENABLED, type TestEnv } from './utils/registration-app';
import { RegistrationData } from './utils/registration-data';
import { connectVerifiedTestDatabase } from './utils/test-database-guard';

const PATH = '/api/v1/auth/register';
const PASSWORD = 'FAKE_SECRET correct horse';

const codeOf = (response: { body: unknown }) =>
  (response.body as { error: { code: string } }).error.code;

describe('Registration protection (e2e)', () => {
  let client: Client;
  let url: string;
  let data: RegistrationData;
  let app: NestExpressApplication<Server>;
  let output: ReturnType<typeof captureOutput>;
  let hash: jest.SpyInstance;
  let before: number[];

  beforeAll(async () => {
    ({ client, url } = await connectVerifiedTestDatabase());
    data = new RegistrationData(client);
  });

  afterAll(() => client.end());

  beforeEach(async () => {
    before = await data.countAll();
    output = captureOutput();
    hash = jest.spyOn(argon2, 'hash');
  });

  afterEach(async () => {
    await app.close();
    const log = output.read();
    output.restore();
    jest.restoreAllMocks();
    await data.cleanup();
    expect(await data.countAll()).toEqual(before);
    expect(log).not.toContain('FAKE_SECRET');
    expect(log).not.toContain('$argon2id$');
  });

  const input = () => ({
    account: data.createAccount(),
    password: PASSWORD,
    name: '王小明',
  });
  const post = (body: object, headers: Record<string, string> = {}) =>
    request(app.getHttpServer()).post(PATH).set(headers).send(body);

  describe('CR-011 registration is closed', () => {
    it.each<[string, TestEnv]>([
      ['nothing is set', {}],
      ['the flag is missing', { NODE_ENV: 'test' }],
      [
        'the flag is false',
        { NODE_ENV: 'test', REGISTRATION_ENABLED: 'false' },
      ],
      ['the flag is invalid', { NODE_ENV: 'test', REGISTRATION_ENABLED: '1' }],
      ['NODE_ENV is missing', { REGISTRATION_ENABLED: 'true' }],
      [
        'NODE_ENV is misspelled',
        { NODE_ENV: 'developement', REGISTRATION_ENABLED: 'true' },
      ],
      [
        'NODE_ENV is production',
        { NODE_ENV: 'production', REGISTRATION_ENABLED: 'true' },
      ],
    ])('should return 404 when %s', async (_name, env) => {
      app = await createApp({ ...env, REGISTER_THROTTLE_LIMIT: '1' });
      const prisma = app.get(PrismaService);
      const transaction = jest.spyOn(prisma, '$transaction');
      const findMember = jest.spyOn(prisma.member, 'findUnique');

      // 合法、不合法、過大與格式錯誤的內容都無法分辨功能是否存在，也不會計入流量
      for (const body of [
        JSON.stringify(input()),
        '{}',
        '{"bad',
        `{"name":"${'x'.repeat(20_000)}"}`,
      ]) {
        const response = await request(app.getHttpServer())
          .post(PATH)
          .set('Content-Type', 'application/json')
          .send(body);
        expect([response.status, codeOf(response)]).toEqual([404, 'NOT_FOUND']);
        expect(response.body).toMatchObject({ path: 'unknown' });
        expect(response.headers).not.toHaveProperty('x-ratelimit-limit');
      }

      expect(hash).not.toHaveBeenCalled();
      expect(transaction).not.toHaveBeenCalled();
      expect(findMember).not.toHaveBeenCalled();
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    });

    it.each([
      ['disabled', { NODE_ENV: 'test' }, false],
      ['enabled', ENABLED, true],
    ])('Swagger when %s', async (_name, env, documented) => {
      app = await createApp({ ...env, SWAGGER_ENABLED: 'true' });
      const response = await request(app.getHttpServer())
        .get('/docs-json')
        .expect(200);
      const document = response.body as {
        paths: Record<
          string,
          Record<string, { responses: object; requestBody: object }>
        >;
        components: {
          schemas: Record<string, { required: string[]; properties: object }>;
        };
      };

      expect(Object.keys(document.paths)).toEqual(
        documented ? ['/api/v1/health', PATH] : ['/api/v1/health'],
      );
      if (!documented) {
        expect(Object.keys(document.components.schemas)).toEqual([
          'HealthResponseDto',
        ]);
        return;
      }
      expect(Object.keys(document.paths[PATH])).toEqual(['post']);
      expect(Object.keys(document.paths[PATH].post.responses)).toEqual([
        '201',
        '400',
        '409',
        '413',
        '429',
        '500',
        '503',
      ]);
      const { RegisterDto, RegisteredMemberDto } = document.components.schemas;
      expect(RegisterDto.required).toEqual(['account', 'password', 'name']);
      expect(Object.keys(RegisterDto.properties)).toEqual(RegisterDto.required);
      expect(Object.keys(RegisteredMemberDto.properties)).toEqual([
        'memberId',
        'account',
        'name',
        'status',
        'roles',
        'createdAt',
      ]);
    });
  });

  describe('rate limit', () => {
    it('N9 should return 429 after 20 requests without hashing', async () => {
      app = await createApp(ENABLED);
      for (let i = 0; i < 20; i++) {
        expect((await post({})).status).toBe(400);
      }

      const response = await post(input());

      expect([response.status, codeOf(response)]).toEqual([
        429,
        'TOO_MANY_REQUESTS',
      ]);
      const retryAfter = Number(response.headers['retry-after']);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(60);
      expect(hash).not.toHaveBeenCalled();
      // 流量限制只套用在註冊，不影響其他 API
      for (let i = 0; i < 25; i++) {
        await request(app.getHttpServer()).get('/api/v1/health').expect(200);
      }
    });

    it('should accept requests again after the window', async () => {
      app = await createApp({
        ...ENABLED,
        REGISTER_THROTTLE_LIMIT: '1',
        REGISTER_THROTTLE_TTL_MS: '1000',
      });
      expect((await post({})).status).toBe(400);
      const blocked = await post({});
      expect([blocked.status, blocked.headers['retry-after']]).toEqual([
        429,
        '1',
      ]);

      await new Promise((resolve) => setTimeout(resolve, 1100));
      expect((await post({})).status).toBe(400);
    });

    const forwarded = (i: number) => ({
      'X-Forwarded-For': `203.0.113.${i}`,
      Forwarded: `for=203.0.113.${i}`,
      'X-Real-IP': `203.0.113.${i}`,
    });

    it.each([
      ['no proxy is trusted', undefined],
      ['another proxy is trusted', '192.0.2.1'],
    ])(
      'N12 should ignore forged proxy headers when %s',
      async (_name, proxy) => {
        app = await createApp({
          ...ENABLED,
          REGISTER_THROTTLE_LIMIT: '2',
          ...(proxy && { TRUST_PROXY: proxy }),
        });
        const statuses: number[] = [];
        for (let i = 1; i <= 4; i++) {
          statuses.push((await post({}, forwarded(i))).status);
        }
        expect(statuses).toEqual([400, 400, 429, 429]);
      },
    );

    it('N12 should use the address reported by a trusted proxy', async () => {
      app = await createApp({
        ...ENABLED,
        REGISTER_THROTTLE_LIMIT: '1',
        TRUST_PROXY: '127.0.0.1',
      });
      await app.listen(0, '127.0.0.1');
      expect((await post({}, forwarded(1))).status).toBe(400);
      expect((await post({}, forwarded(2))).status).toBe(400);
      // 客戶端自行加在左側的位址不會被採用
      const spoofed = { 'X-Forwarded-For': '198.51.100.9, 203.0.113.1' };
      expect((await post({}, spoofed)).status).toBe(429);
    });
  });

  describe('CR-010 hash resources', () => {
    /** 占用所有執行名額，回傳釋放函式。 */
    function occupy(queue: HashQueue, count: number): () => void {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      for (let i = 0; i < count; i++) {
        void queue.run(() => gate);
      }
      return release;
    }

    async function waitFor(condition: () => boolean): Promise<void> {
      const deadline = Date.now() + 4000;
      while (!condition()) {
        if (Date.now() > deadline) {
          throw new Error('等待的狀態沒有發生');
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    }

    it('should return 503 when the queue is full or the wait times out', async () => {
      app = await createApp({
        ...ENABLED,
        PASSWORD_HASH_MAX_CONCURRENCY: '1',
        PASSWORD_HASH_MAX_QUEUE: '1',
        PASSWORD_HASH_QUEUE_TIMEOUT_MS: '500',
      });
      const queue = app.get(HashQueue);
      const release = occupy(queue, 1);

      const waiting = post(input()).then((response) => response);
      await waitFor(() => queue.waitingCount === 1);
      const full = await post(input());
      const timedOut = await waiting;

      for (const response of [full, timedOut]) {
        expect([response.status, codeOf(response)]).toEqual([
          503,
          'SERVER_BUSY',
        ]);
      }
      expect(hash).not.toHaveBeenCalled();
      expect([queue.activeCount, queue.waitingCount]).toEqual([1, 0]);

      // 名額釋放後恢復正常
      release();
      await waitFor(() => queue.activeCount === 0);
      expect((await post(input())).status).toBe(201);
    });

    /** 送出請求後可由測試主動斷線。 */
    async function sendAndHold(body: object) {
      await app.listen(0, '127.0.0.1');
      const { port } = app.getHttpServer().address() as AddressInfo;
      const json = JSON.stringify(body);
      const outgoing = httpRequest({
        host: '127.0.0.1',
        port,
        path: PATH,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(json),
        },
      });
      outgoing.on('error', () => undefined);
      outgoing.end(json);
      return outgoing;
    }

    it('should leave the queue when the client disconnects', async () => {
      app = await createApp({ ...ENABLED, PASSWORD_HASH_MAX_CONCURRENCY: '1' });
      const queue = app.get(HashQueue);
      const release = occupy(queue, 1);

      const outgoing = await sendAndHold(input());
      await waitFor(() => queue.waitingCount === 1);
      outgoing.destroy();
      await waitFor(() => queue.waitingCount === 0);

      release();
      await waitFor(() => output.read().includes('REQUEST_CANCELLED'));
      expect(queue.activeCount).toBe(0);
      expect(hash).not.toHaveBeenCalled();
      expect(await data.countAll()).toEqual(before);
    });

    it('should hold the slot until a running hash ends after a disconnect', async () => {
      app = await createApp({ ...ENABLED, PASSWORD_HASH_MAX_CONCURRENCY: '1' });
      const queue = app.get(HashQueue);
      let finish!: (value: string) => void;
      hash.mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      );

      const outgoing = await sendAndHold(input());
      await waitFor(() => hash.mock.calls.length === 1);
      outgoing.destroy();
      await waitFor(() => outgoing.closed);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(queue.activeCount).toBe(1);

      finish('unused');
      await waitFor(() => output.read().includes('REQUEST_CANCELLED'));
      expect(queue.activeCount).toBe(0);
      // 客戶端收不到結果，因此不建立會員
      expect(await data.countAll()).toEqual(before);
    });

    it('R3 should keep the member when the client disconnects after the transaction started', async () => {
      app = await createApp(ENABLED);
      const prisma = app.get(PrismaService);
      const original = prisma.$transaction.bind(prisma) as (
        run: unknown,
      ) => Promise<unknown>;
      let proceed!: () => void;
      const gate = new Promise<void>((resolve) => {
        proceed = resolve;
      });
      const transaction = jest
        .spyOn(prisma, '$transaction')
        .mockImplementation(async (run: unknown) => {
          await gate;
          return original(run);
        });

      const body = input();
      const outgoing = await sendAndHold(body);
      await waitFor(() => transaction.mock.calls.length === 1);
      outgoing.destroy();
      await waitFor(() => outgoing.closed);
      await new Promise((resolve) => setTimeout(resolve, 100));
      proceed();
      await transaction.mock.results[0].value;

      // 客戶端沒有收到 201，但會員、授權與稽核都已提交，因此重試得到 409
      expect(await data.countAll()).toEqual(before.map((count) => count + 1));
      const retry = await post(body);
      expect([retry.status, codeOf(retry)]).toEqual([
        409,
        'ACCOUNT_ALREADY_EXISTS',
      ]);
      expect(await data.countAll()).toEqual(before.map((count) => count + 1));
    });

    it('should survive more requests than the limits with real hashes', async () => {
      app = await createApp({ ...ENABLED, REGISTER_THROTTLE_LIMIT: '1000' });
      await app.listen(0, '127.0.0.1');
      const queue = app.get(HashQueue);
      let peakActive = 0;
      let peakWaiting = 0;
      const timer = setInterval(() => {
        peakActive = Math.max(peakActive, queue.activeCount);
        peakWaiting = Math.max(peakWaiting, queue.waitingCount);
      }, 1);

      const results = await Promise.all(
        Array.from({ length: 120 }, () => post(input())),
      );
      clearInterval(timer);

      const count = (status: number) =>
        results.filter((response) => response.status === status).length;
      expect(count(201) + count(503)).toBe(120);
      // 至少完成名額與佇列所能容納的數量
      expect(count(201)).toBeGreaterThanOrEqual(54);
      expect(peakActive).toBeLessThanOrEqual(4);
      expect(peakWaiting).toBeLessThanOrEqual(50);
      expect([queue.activeCount, queue.waitingCount]).toEqual([0, 0]);
      expect(hash).toHaveBeenCalledTimes(count(201));
      expect(await data.countAll()).toEqual(
        before.map((value) => value + count(201)),
      );
    }, 30_000);
  });

  it('should return SERVICE_UNAVAILABLE when the database is unreachable', async () => {
    // 經由本機轉送連線到同一個測試資料庫，才能模擬執行中斷線
    const sockets = new Set<Socket>();
    const proxy = createServer((socket) => {
      const target = connect(5434, '127.0.0.1');
      for (const item of [socket, target]) {
        sockets.add(item);
        item.on('error', () => undefined);
      }
      socket.pipe(target).pipe(socket);
    }).listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const proxied = new URL(url);
    proxied.port = String((proxy.address() as AddressInfo).port);

    app = await createApp({ ...ENABLED, DATABASE_URL: proxied.href });
    expect((await post(input())).status).toBe(201);
    proxy.close();
    sockets.forEach((socket) => socket.destroy());

    const response = await post(input());
    expect([response.status, codeOf(response)]).toEqual([
      503,
      'SERVICE_UNAVAILABLE',
    ]);
    expect(response.text).not.toMatch(/DATABASE|127\.0\.0\.1/);
    expect(output.read()).toContain('（DATABASE_UNAVAILABLE）');
  });
});
