import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { SafeLogger } from '../../safe-logger';
import {
  API_ERRORS,
  type ApiErrorCode,
  AppError,
  type ErrorDetail,
  RequestCancelledError,
} from '../errors/app-error';
import { classifyFailure, type FailureReason } from '../errors/database-error';
import { getRequestId } from '../http/request-id';
import { toSafeRoute } from '../http/routes';

interface Failure {
  code: ApiErrorCode;
  details?: ErrorDetail[];
  /** 只寫入日誌，不對外回應。 */
  reason?: FailureReason;
}

/**
 * 統一錯誤格式（V1.2 第 6 節）。
 * 回應與日誌只使用固定文字，不輸出例外的訊息、stack、meta，也不輸出原始網址與 Header。
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: SafeLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const context = {
      method: request.method,
      route: toSafeRoute(request.originalUrl),
      requestId: getRequestId(response),
    };

    const failure = resolveFailure(exception);
    if (failure === 'CANCELLED') {
      this.logger.reportRequestCancelled(context);
      return;
    }

    const { code, details, reason } = failure;
    const { status, message } = API_ERRORS[code];
    this.logger.reportRequestFailure({ ...context, status, code, reason });

    if (response.headersSent || response.destroyed) {
      return;
    }
    response.status(status).json({
      success: false,
      error: { code, message, ...(details && { details }) },
      // 404 不透露網址是否為已知但停用的功能
      path: code === 'NOT_FOUND' ? 'unknown' : context.route,
      timestamp: new Date().toISOString(),
    });
  }
}

function resolveFailure(exception: unknown): Failure | 'CANCELLED' {
  try {
    if (exception instanceof RequestCancelledError) {
      return 'CANCELLED';
    }
    if (exception instanceof AppError) {
      return { code: exception.code, details: exception.details };
    }
    const status = readClientErrorStatus(exception);
    if (status !== undefined) {
      return { code: toClientErrorCode(status) };
    }
  } catch {
    // 異常物件（例如 getter 或 Proxy 拋出錯誤）一律視為內部錯誤
  }
  const reason = classifyFailure(exception);
  return {
    code:
      reason === 'DATABASE_UNAVAILABLE'
        ? 'SERVICE_UNAVAILABLE'
        : 'INTERNAL_ERROR',
    reason,
  };
}

/** 取得框架產生的 4xx 狀態碼；其他錯誤回傳 undefined。 */
function readClientErrorStatus(exception: unknown): number | undefined {
  let status: unknown;
  if (exception instanceof HttpException) {
    status = exception.getStatus();
  } else if (
    // body-parser 使用 http-errors；expose 為 true 代表請求本身有問題
    exception instanceof Error &&
    Reflect.get(exception, 'expose') === true
  ) {
    status = Reflect.get(exception, 'status');
  }
  return typeof status === 'number' && status >= 400 && status < 500
    ? status
    : undefined;
}

function toClientErrorCode(status: number): ApiErrorCode {
  switch (status) {
    case 404:
      return 'NOT_FOUND';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 429:
      return 'TOO_MANY_REQUESTS';
    default:
      return 'BAD_REQUEST';
  }
}
