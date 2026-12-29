import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const SWAGGER_ENVIRONMENTS = ['development', 'test'];

/**
 * Swagger 預設關閉（Fail-Closed）。兩個條件必須同時成立才會開放：
 * 1. NODE_ENV 明確為 development 或 test。
 * 2. SWAGGER_ENABLED 明確為 true。
 * 只忽略大小寫與前後空白；production、未設定、空字串與其他值一律關閉。
 */
export function isSwaggerEnabled(
  nodeEnv: string | undefined,
  swaggerEnabled: string | undefined,
): boolean {
  return (
    SWAGGER_ENVIRONMENTS.includes(normalize(nodeEnv)) &&
    normalize(swaggerEnabled) === 'true'
  );
}

function normalize(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

/**
 * 在 /docs 提供 Swagger UI，並在 /docs-json、/docs-yaml 提供 OpenAPI 文件。
 * 必須在 setGlobalPrefix() 之後呼叫，文件才會包含正確的 API 路徑。
 * 停用時不註冊任何文件路由，因此 UI、文件與靜態資源都會回傳 404。
 */
export function setupSwagger(app: INestApplication): void {
  if (!isSwaggerEnabled(process.env.NODE_ENV, process.env.SWAGGER_ENABLED)) {
    return;
  }

  const config = new DocumentBuilder()
    .setTitle('Grandma OK API')
    .setDescription('阿嬤 OK 社區匹克球活動管理系統 API')
    .setVersion('1.0.0')
    .build();

  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
