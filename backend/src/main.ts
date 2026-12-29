import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { setupSwagger } from './swagger.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  //在建立 NestJS Application 後，新增一行：
  app.enableShutdownHooks();
  
  // 設定統一的 API 路由前綴。以後呼叫都是api/v1...
  app.setGlobalPrefix('api/v1');

  // API 文件 /docs 預設關閉，開放條件見 swagger.setup.ts
  setupSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
  
}
bootstrap();
