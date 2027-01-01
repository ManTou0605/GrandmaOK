/** API 錯誤代碼、HTTP 狀態碼與對外訊息（V1.2 第 6 節）。訊息一律為固定文字。 */
export const API_ERRORS = {
  VALIDATION_ERROR: { status: 400, message: '輸入資料不正確' },
  BAD_REQUEST: { status: 400, message: '請求格式不正確' },
  NOT_FOUND: { status: 404, message: '找不到資源' },
  ACCOUNT_ALREADY_EXISTS: { status: 409, message: '此帳號已被註冊' },
  PAYLOAD_TOO_LARGE: { status: 413, message: '請求內容過大' },
  TOO_MANY_REQUESTS: { status: 429, message: '請求次數過多，請稍後再試' },
  ROLE_NOT_CONFIGURED: { status: 500, message: '系統發生錯誤，請稍後再試' },
  INTERNAL_ERROR: { status: 500, message: '系統發生錯誤，請稍後再試' },
  SERVER_BUSY: { status: 503, message: '系統忙碌中，請稍後再試' },
  SERVICE_UNAVAILABLE: {
    status: 503,
    message: '服務暫時無法使用，請稍後再試',
  },
} as const;

export type ApiErrorCode = keyof typeof API_ERRORS;

/** 驗證錯誤的欄位與原因，只能使用程式定義的文字，不得包含使用者輸入。 */
export interface ErrorDetail {
  field: string;
  reasons: string[];
}

/** 可以直接對應到錯誤代碼的錯誤。 */
export class AppError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly details?: ErrorDetail[],
  ) {
    super(code);
    this.name = 'AppError';
  }
}

/** 客戶端已斷線，不需要也無法回應。 */
export class RequestCancelledError extends Error {
  constructor() {
    super('REQUEST_CANCELLED');
    this.name = 'RequestCancelledError';
  }
}
