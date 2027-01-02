import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { setupSwagger } from '../../src/swagger.setup';

const ENV_KEYS = [
  'NODE_ENV',
  'DATABASE_URL',
  'SWAGGER_ENABLED',
  'REGISTRATION_ENABLED',
  'REGISTER_THROTTLE_LIMIT',
  'REGISTER_THROTTLE_TTL_MS',
  'HTTP_BODY_LIMIT',
  'PASSWORD_HASH_MAX_CONCURRENCY',
  'PASSWORD_HASH_MAX_QUEUE',
  'PASSWORD_HASH_QUEUE_TIMEOUT_MS',
  'TRUST_PROXY',
] as const;

export type TestEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

/** 明確啟用註冊功能的環境。 */
export const ENABLED: TestEnv = {
  NODE_ENV: 'test',
  REGISTRATION_ENABLED: 'true',
};

/**
 * 以正式啟動相同的設定建立應用程式。
 * 未指定的變數一律視為未設定，因此結果不受 backend/.env 影響；建立後還原環境變數。
 * controllers 只用來加入測試專用的路由。
 */
export async function createApp(
  env: TestEnv,
  controllers: Type[] = [],
): Promise<NestExpressApplication<Server>> {
  const original = { ...process.env };
  const databaseUrl = process.env.DATABASE_URL;
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  Object.assign(process.env, { DATABASE_URL: databaseUrl }, env);

  try {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers,
    }).compile();
    const app = moduleFixture.createNestApplication<
      NestExpressApplication<Server>
    >({ bodyParser: false });
    configureApp(app);
    setupSwagger(app);
    await app.init();
    return app;
  } finally {
    for (const key of ENV_KEYS) {
      delete process.env[key];
      if (original[key] !== undefined) {
        process.env[key] = original[key];
      }
    }
  }
}
