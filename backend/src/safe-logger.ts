import { ConsoleLogger } from '@nestjs/common';
import type { ApiErrorCode } from './common/errors/app-error';
import type { FailureReason } from './common/errors/database-error';
import {
  classifyStartupError,
  formatStartupError,
  type StartupErrorCode,
} from './startup-error';

/** 啟動流程的階段，由 main.ts 指定。 */
export type StartupPhase = 'create' | 'init' | 'listen';

/** 單一請求的維運資訊。route 與 requestId 必須是安全的固定值，不得使用原始網址或 Header。 */
export interface RequestContext {
  method: string;
  route: string;
  requestId: string;
}

export interface RequestFailure extends RequestContext {
  status: number;
  code: ApiErrorCode;
  reason?: FailureReason;
}

/** 可以顯示的日誌來源。其他來源一律不顯示，避免把參數誤當成來源輸出。 */
const KNOWN_CONTEXTS: ReadonlySet<string> = new Set([
  'Bootstrap',
  'ExceptionHandler',
  'ExceptionsHandler',
  'NestApplication',
  'NestApplicationContext',
  'NestFactory',
  'PrismaService',
]);

/**
 * 整個應用程式使用的 Logger。
 *
 * error、warn、fatal 可能帶有錯誤物件、原始訊息或 stack，其中可能含有連線字串或密碼，
 * 因此一律改為固定文字：錯誤物件只顯示 startup-error.ts 的分類，其他內容不顯示。
 * log、debug、verbose 保持原樣，保留啟動、路由載入與資料庫連線狀態等資訊。
 */
export class SafeLogger extends ConsoleLogger {
  override error(message: unknown, ...optionalParams: unknown[]): void {
    this.write(
      'error',
      `錯誤內容已隱藏（${describe(message)}）`,
      optionalParams,
    );
  }

  override warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write(
      'warn',
      `警告內容已隱藏（${describe(message)}）`,
      optionalParams,
    );
  }

  override fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write(
      'fatal',
      `錯誤內容已隱藏（${describe(message)}）`,
      optionalParams,
    );
  }

  reportStartupFailure(phase: StartupPhase, code: StartupErrorCode): void {
    super.error(
      `後端啟動失敗（階段：${phase}）：${formatStartupError(code)}`,
      'Bootstrap',
    );
  }

  reportCloseFailure(code: StartupErrorCode): void {
    super.error(
      `啟動失敗後無法正常關閉：${formatStartupError(code)}`,
      'Bootstrap',
    );
  }

  reportForcedExit(seconds: number): void {
    super.error(`關閉資源超過 ${seconds} 秒，強制結束`, 'Bootstrap');
  }

  /** 例如「POST /api/v1/auth/register 500 INTERNAL_ERROR（DATABASE_ERROR） requestId=…」。 */
  reportRequestFailure(failure: RequestFailure): void {
    const { method, route, requestId, status, code, reason } = failure;
    const text =
      `${method} ${route} ${status} ${code}` +
      `${reason ? `（${reason}）` : ''} requestId=${requestId}`;
    if (status >= 500) {
      super.error(text, 'HTTP');
    } else {
      super.warn(text, 'HTTP');
    }
  }

  /** 客戶端在回應前斷線。 */
  reportRequestCancelled({ method, route, requestId }: RequestContext): void {
    super.warn(
      `${method} ${route} REQUEST_CANCELLED requestId=${requestId}`,
      'HTTP',
    );
  }

  private write(
    level: 'error' | 'warn' | 'fatal',
    text: string,
    optionalParams: unknown[],
  ): void {
    const context = optionalParams.at(-1);
    if (typeof context === 'string' && KNOWN_CONTEXTS.has(context)) {
      super[level](text, context);
    } else {
      super[level](text);
    }
  }
}

function describe(message: unknown): string {
  return formatStartupError(classifyStartupError(message));
}
