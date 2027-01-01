import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

/** 從未知型別的回應取出 timestamp；不是字串時測試失敗。 */
function readTimestamp(body: unknown): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'timestamp' in body &&
    typeof body.timestamp === 'string'
  ) {
    return body.timestamp;
  }
  throw new Error('Health Check 回應的 timestamp 不是字串');
}

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();

    app.setGlobalPrefix('api/v1');

    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/api/v1/health (GET)', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    const timestamp = readTimestamp(response.body);

    expect(response.body).toEqual({
      success: true,
      message: 'Grandma OK API is running',
      version: '1.0.0',
      timestamp,
    });
    // timestamp 必須是 ISO 8601（UTC）字串，還原後與原值完全相同
    expect(new Date(timestamp).toISOString()).toBe(timestamp);
  });
});
