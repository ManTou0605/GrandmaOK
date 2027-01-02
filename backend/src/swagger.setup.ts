import type { INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AuthModule } from './auth/auth.module';
import { AppConfig } from './config/app.config';
import { isEnabledOutsideProduction } from './config/non-production-flag';

/** Swagger 預設關閉（Fail-Closed），開放條件見 isEnabledOutsideProduction()。 */
export function isSwaggerEnabled(
  nodeEnv: string | undefined,
  swaggerEnabled: string | undefined,
): boolean {
  return isEnabledOutsideProduction(nodeEnv, swaggerEnabled);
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

  const document = SwaggerModule.createDocument(app, config, {
    include: getDocumentedModules(app),
  });
  SwaggerModule.setup('docs', app, document);
}

/** 註冊功能關閉時，文件不包含註冊 API 與其資料型別（CR-011）。 */
function getDocumentedModules(app: INestApplication) {
  const { registrationEnabled } = app.get(AppConfig);
  return [...app.get(ModulesContainer).values()]
    .map((module) => module.metatype)
    .filter((module) => registrationEnabled || module !== AuthModule);
}
