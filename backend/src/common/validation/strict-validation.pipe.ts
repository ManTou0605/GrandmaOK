import {
  type ArgumentMetadata,
  Injectable,
  type ValidationError,
  ValidationPipe,
} from '@nestjs/common';
import { AppError, type ErrorDetail } from '../errors/app-error';

const UNDEFINED_FIELD: ErrorDetail = {
  field: 'body',
  reasons: ['包含未定義的欄位'],
};

/** class-transformer 會直接忽略這些名稱，不會交給 whitelist 檢查，因此先行拒絕。 */
const IGNORED_BY_TRANSFORMER = ['__proto__', 'constructor'];

/**
 * 驗證 DTO 並拒絕未定義的欄位。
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
    if (metadata.type === 'body') {
      // 陣列會被逐項轉換，略過整體的欄位檢查
      if (Array.isArray(value)) {
        throw new AppError('VALIDATION_ERROR', [
          { field: 'body', reasons: ['必須是 JSON 物件'] },
        ]);
      }
      if (
        typeof value === 'object' &&
        value !== null &&
        IGNORED_BY_TRANSFORMER.some((name) => Object.hasOwn(value, name))
      ) {
        throw new AppError('VALIDATION_ERROR', [UNDEFINED_FIELD]);
      }
    }
    return (await super.transform(value, metadata)) as unknown;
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
