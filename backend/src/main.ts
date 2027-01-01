import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { describeStartupError } from './startup-error';
import { setupSwagger } from './swagger.setup';

/** 啟動失敗後，等待資源關閉的時間上限。 */
const FORCE_EXIT_MS = 5000;

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  let app: INestApplication | undefined;

  try {
    // abortOnError: false 讓建立階段的錯誤也由下方的 catch 統一處理
    app = await NestFactory.create(AppModule, { abortOnError: false });

    //在建立 NestJS Application 後，新增一行：
    app.enableShutdownHooks();

    // 設定統一的 API 路由前綴。以後呼叫都是api/v1...
    app.setGlobalPrefix('api/v1');

    // API 文件 /docs 預設關閉，開放條件見 swagger.setup.ts
    setupSwagger(app);

    await app.listen(process.env.PORT ?? 3000);
  } catch (error) {
    logger.error(`後端啟動失敗：${describeStartupError(error)}`);

    // 先設定結束代碼與時限，即使 close() 沒有回應，程序仍會以代碼 1 結束
    process.exitCode = 1;
    setTimeout(() => process.exit(1), FORCE_EXIT_MS).unref();

    // 執行 onModuleDestroy，關閉已建立的資料庫連線
    await app?.close();
  }
}

bootstrap().catch((error: unknown) => {
  logger.error(`啟動失敗後無法正常關閉：${describeStartupError(error)}`);
  process.exit(1);
});
