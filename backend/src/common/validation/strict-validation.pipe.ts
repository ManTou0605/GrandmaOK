import {
  type ArgumentMetadata,
  Injectable,
  type ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { AppError, type ErrorDetail } from '../errors/app-error';
import { getAllowedFields } from './allowed-fields';

const UNDEFINED_FIELD: ErrorDetail = {
  field: 'body',
  reasons: ['包含未定義的欄位'],
};

/**
 * 驗證 DTO 並拒絕未定義的欄位，分為兩層：
 * 1. 轉換之前，以 DTO 的 Allowlist 檢查原始 JSON 的欄位（CR-019）。NestJS 會先刪除 __proto__、
 *    prototype 與 constructor，class-transformer 會忽略 toString 等繼承的方法，因此轉換後的
 *    whitelist 看不到這些欄位。
 * 2. 轉換之後，由 class-validator 的 whitelist 與 forbidNonWhitelisted 再檢查一次。
 *
 * 第一層只檢查最外層的欄位；巢狀物件目前只有第二層保護。
 * 錯誤內容不含使用者輸入的值；未定義的欄位名稱也是使用者輸入，因此只回報 body。
 */
@Injectable()
export class StrictValidationPipe extends ValidationPipe {
  constructor() {
    super({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      stopAtFirstError: true,
      validationError: { target: false, value: false },
      exceptionFactory: (errors) =>
        new AppError('VALIDATION_ERROR', toDetails(errors)),
    });
  }

  override async transform(
    value: unknown,
    metadata: ArgumentMetadata,
  ): Promise<unknown> {
    const { type, metatype } = metadata;
    // 陣列會被逐項轉換，略過整體的欄位檢查
    if (type === 'body' && Array.isArray(value)) {
      throw new AppError('VALIDATION_ERROR', [
        { field: 'body', reasons: ['必須是 JSON 物件'] },
      ]);
    }
    if (
      type === 'body' &&
      metatype &&
      this.toValidate(metadata) &&
      typeof value === 'object' &&
      value !== null
    ) {
      const allowed = getAllowedFields(metatype);
      const entries = Object.entries(value);
      const known = entries.filter(([field]) => allowed.has(field));
      if (known.length < entries.length) {
        return this.rejectUndefinedField(Object.fromEntries(known), metadata);
      }
    }
    return this.validateDto(value, metadata);
  }

  private async validateDto(
    value: unknown,
    metadata: ArgumentMetadata,
  ): Promise<unknown> {
    return (await super.transform(value, metadata)) as unknown;
  }

  /** 一定會拋出錯誤。仍會驗證已定義的欄位，讓使用者一次看到所有問題。 */
  private async rejectUndefinedField(
    known: object,
    metadata: ArgumentMetadata,
  ): Promise<never> {
    let details: ErrorDetail[] = [];
    try {
      await this.validateDto(known, metadata);
    } catch (error) {
      if (!(error instanceof AppError)) {
        throw error;
      }
      details = (error.details ?? []).filter(
        (detail) => detail !== UNDEFINED_FIELD,
      );
    }
    throw new AppError('VALIDATION_ERROR', [...details, UNDEFINED_FIELD]);
  }
}

function toDetails(errors: ValidationError[]): ErrorDetail[] {
  const details: ErrorDetail[] = [];
  let hasUndefinedField = false;
  for (const { property, constraints = {} } of errors) {
    if ('whitelistValidation' in constraints || property === undefined) {
      hasUndefinedField = true;
    } else {
      details.push({ field: property, reasons: Object.values(constraints) });
    }
  }
  return hasUndefinedField ? [...details, UNDEFINED_FIELD] : details;
}
