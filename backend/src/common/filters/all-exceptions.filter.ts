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
import { REGISTER_ROUTE, toSafeRoute } from '../http/routes';

/** 沒有專屬錯誤代碼的 4xx（例如 401、403）使用的固定訊息。 */
const UNMAPPED_CLIENT_ERROR_MESSAGE = '無法處理此請求';

/**
 * 讀取 Body 失敗時，依 API 契約統一回傳 400 BAD_REQUEST 的路由（註冊 API：V1.2 第 6 節）。
 * 只影響 Body 解析錯誤，不影響 Guard 或 Controller 拋出的例外。其他 API 保留原本的狀態碼。
 */
const BODY_ERROR_AS_BAD_REQUEST: ReadonlySet<string> = new Set([
  REGISTER_ROUTE,
]);

interface Failure {
  code: ApiErrorCode;
  /** 未指定時使用 API_ERRORS 的狀態碼與訊息。 */
  status?: number;
  message?: string;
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

    const failure = resolveFailure(exception, context.route);
    if (failure === 'CANCELLED') {
      this.logger.reportRequestCancelled(context);
      return;
    }

    const { code, details, reason } = failure;
    const { status, message } = { ...API_ERRORS[code], ...failure };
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

function resolveFailure(
  exception: unknown,
  route: string,
): Failure | 'CANCELLED' {
  try {
    if (exception instanceof RequestCancelledError) {
      return 'CANCELLED';
    }
    if (exception instanceof AppError) {
      return { code: exception.code, details: exception.details };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (isClientError(status)) {
        return toClientFailure(status);
      }
    } else if (isBodyError(exception)) {
      const status: unknown = Reflect.get(exception, 'status');
      if (isClientError(status)) {
        return status !== 413 && BODY_ERROR_AS_BAD_REQUEST.has(route)
          ? { code: 'BAD_REQUEST' }
          : toClientFailure(status);
      }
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

/** body-parser 使用 http-errors；expose 為 true 代表請求本身有問題。 */
function isBodyError(exception: unknown): exception is Error {
  return (
    exception instanceof Error && Reflect.get(exception, 'expose') === true
  );
}

function isClientError(status: unknown): status is number {
  return (
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status < 500
  );
}

/**
 * 一律保留原本的狀態碼，401、403、409 等語意才不會改變。
 * V1.2 沒有專屬代碼的狀態碼，暫時使用 BAD_REQUEST 代碼；新增公開代碼必須先經 PM 核准。
 */
function toClientFailure(status: number): Failure {
  switch (status) {
    case 400:
      return { code: 'BAD_REQUEST' };
    case 404:
      return { code: 'NOT_FOUND' };
    case 413:
      return { code: 'PAYLOAD_TOO_LARGE' };
    case 429:
      return { code: 'TOO_MANY_REQUESTS' };
    default:
      return {
        code: 'BAD_REQUEST',
        status,
        message: UNMAPPED_CLIENT_ERROR_MESSAGE,
      };
  }
}
