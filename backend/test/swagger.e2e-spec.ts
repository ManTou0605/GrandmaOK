import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { setupSwagger } from './../src/swagger.setup';

const DOC_PATHS = [
  '/docs',
  '/docs/',
  '/docs/index.html',
  '/docs-json',
  '/docs-yaml',
  '/docs/swagger-ui-init.js',
  '/docs/swagger-ui.css',
  '/docs/swagger-ui-bundle.js',
  '/docs/swagger-ui-standalone-preset.js',
  '/docs/favicon-32x32.png',
];

interface OpenApiJson {
  info: { title: string; description: string; version: string };
  paths: Record<
    string,
    Record<
      string,
      {
        summary?: string;
        responses: Record<
          string,
          { content: Record<string, { schema: { $ref: string } }> }
        >;
      }
    >
  >;
  components: {
    schemas: Record<
      string,
      { required: string[]; properties: Record<string, { type: string }> }
    >;
  };
}

describe('Swagger (e2e)', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  let app: INestApplication<App>;

  async function createApp(nodeEnv: string): Promise<void> {
    process.env.NODE_ENV = nodeEnv;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    setupSwagger(app);
    await app.init();
  }

  async function expectHealthUnchanged(): Promise<void> {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(response.body).toEqual({
      success: true,
      message: 'Grandma OK API is running',
      version: '1.0.0',
      timestamp: expect.any(String) as string,
    });
  }

  afterEach(async () => {
    await app.close();
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe('non-production', () => {
    beforeEach(() => createApp('development'));

    it.each(DOC_PATHS)('GET %s should return 200', async (path) => {
      await request(app.getHttpServer()).get(path).expect(200);
    });

    it('should describe only the Health Check API', async () => {
      const response = await request(app.getHttpServer())
        .get('/docs-json')
        .expect(200)
        .expect('Content-Type', /json/);
      const document = response.body as OpenApiJson;

      expect(document.info).toMatchObject({
        title: 'Grandma OK API',
        description: '阿嬤 OK 社區匹克球活動管理系統 API',
        version: '1.0.0',
      });
      expect(Object.keys(document.paths)).toEqual(['/api/v1/health']);
      expect(Object.keys(document.paths['/api/v1/health'])).toEqual(['get']);

      const operation = document.paths['/api/v1/health'].get;
      expect(operation.summary).toBe('系統健康檢查');
      expect(operation.responses['200'].content['application/json']).toEqual({
        schema: { $ref: '#/components/schemas/HealthResponseDto' },
      });

      const schema = document.components.schemas.HealthResponseDto;
      expect(schema.required).toEqual([
        'success',
        'message',
        'version',
        'timestamp',
      ]);
      expect(schema.properties).toMatchObject({
        success: { type: 'boolean' },
        message: { type: 'string' },
        version: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
      });
    });

    it('should not change the Health Check response', expectHealthUnchanged);
  });

  describe('production', () => {
    beforeEach(() => createApp('production'));

    it.each(DOC_PATHS)('GET %s should return 404', async (path) => {
      await request(app.getHttpServer()).get(path).expect(404);
    });

    it('should keep the Health Check available', expectHealthUnchanged);
  });
});
