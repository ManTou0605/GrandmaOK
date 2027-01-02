import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from './common/errors/app-error';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { assignRequestId } from './common/http/request-id';
import { API_PREFIX, REGISTER_ROUTE } from './common/http/routes';
import { StrictValidationPipe } from './common/validation/strict-validation.pipe';
import { AppConfig } from './config/app.config';
import { SafeLogger } from './safe-logger';

/**
 * 正式啟動與 E2E 測試共用的 HTTP 設定。
 * 建立應用程式時必須指定 bodyParser: false，才會使用這裡的 Body 上限。
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(AppConfig);

  if (config.trustProxy.length > 0) {
    app.set('trust proxy', config.trustProxy);
  }

  app.use(assignRequestId);

  // 在讀取 Body 之前就拒絕，因此任何內容都回傳 404。RegistrationEnabledGuard 是第二層保護
  if (!config.registrationEnabled) {
    app.use(
      REGISTER_ROUTE,
      (_request: Request, _response: Response, next: NextFunction) =>
        next(new AppError('NOT_FOUND')),
    );
  }

  app.useBodyParser('json', { limit: config.bodyLimitBytes });

  // 設定統一的 API 路由前綴。以後呼叫都是 api/v1...
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(new StrictValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter(new SafeLogger()));

  new Logger('Bootstrap').log(
    `會員註冊 API：${config.registrationEnabled ? '已啟用（僅限開發與測試環境）' : '已關閉'}`,
  );
}
