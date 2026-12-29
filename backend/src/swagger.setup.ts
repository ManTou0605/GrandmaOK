import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** 正式環境一律停用 Swagger。忽略大小寫與前後空白，避免設定筆誤造成開放。 */
export function isSwaggerEnabled(nodeEnv: string | undefined): boolean {
  return nodeEnv?.trim().toLowerCase() !== 'production';
}

/**
 * 在 /docs 提供 Swagger UI，並在 /docs-json、/docs-yaml 提供 OpenAPI 文件。
 * 必須在 setGlobalPrefix() 之後呼叫，文件才會包含正確的 API 路徑。
 * 停用時不註冊任何文件路由，因此 UI、文件與靜態資源都會回傳 404。
 */
export function setupSwagger(app: INestApplication): void {
  if (!isSwaggerEnabled(process.env.NODE_ENV)) {
    return;
  }

  const config = new DocumentBuilder()
    .setTitle('Grandma OK API')
    .setDescription('阿嬤 OK 社區匹克球活動管理系統 API')
    .setVersion('1.0.0')
    .build();

  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
}
