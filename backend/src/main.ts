import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { SafeLogger, type StartupPhase } from './safe-logger';
import { classifyStartupError } from './startup-error';
import { setupSwagger } from './swagger.setup';

/** 啟動失敗後，等待資源關閉的時間上限。 */
const FORCE_EXIT_SECONDS = 5;

// 所有日誌都經過 SafeLogger，包含 NestJS 自己輸出的錯誤
const logger = new SafeLogger();

async function bootstrap(): Promise<void> {
  let app: NestExpressApplication | undefined;
  let phase: StartupPhase = 'create';

  try {
    // abortOnError: false 讓建立階段的錯誤也由下方的 catch 統一處理
    app = await NestFactory.create<NestExpressApplication>(AppModule, {
      abortOnError: false,
      logger,
      // Body 解析與上限由 configureApp() 設定
      bodyParser: false,
    });

    //在建立 NestJS Application 後，新增一行：
    app.enableShutdownHooks();

    // 路由前綴、Body 上限、信任代理、輸入驗證與錯誤格式
    configureApp(app);

    // API 文件 /docs 預設關閉，開放條件見 swagger.setup.ts
    setupSwagger(app);

    // 分開執行，日誌才能指出失敗的階段；init 會連線資料庫
    phase = 'init';
    await app.init();

    phase = 'listen';
    await app.listen(process.env.PORT ?? 3000);
  } catch (error) {
    logger.reportStartupFailure(phase, classifyStartupError(error));

    // 先設定結束代碼與時限，即使 close() 沒有回應，程序仍會以代碼 1 結束
    process.exitCode = 1;
    setTimeout(() => {
      logger.reportForcedExit(FORCE_EXIT_SECONDS);
      process.exit(1);
    }, FORCE_EXIT_SECONDS * 1000).unref();

    // 執行 onModuleDestroy，關閉已建立的資料庫連線
    await app?.close();
  }
}

bootstrap().catch((error: unknown) => {
  logger.reportCloseFailure(classifyStartupError(error));
  process.exit(1);
});
