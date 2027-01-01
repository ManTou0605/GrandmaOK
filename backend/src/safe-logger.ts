import { ConsoleLogger } from '@nestjs/common';
import {
  classifyStartupError,
  formatStartupError,
  type StartupErrorCode,
} from './startup-error';

/** 啟動流程的階段，由 main.ts 指定。 */
export type StartupPhase = 'create' | 'init' | 'listen';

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
