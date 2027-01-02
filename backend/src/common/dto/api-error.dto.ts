import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { API_ERRORS, type ApiErrorCode } from '../errors/app-error';

/** 錯誤回應的 Swagger 型別，只供文件使用。 */
class ErrorDetailDto {
  @ApiProperty({
    description: '欄位名稱；未定義的欄位一律顯示 body',
    example: 'password',
  })
  field!: string;

  @ApiProperty({
    description: '不符合的原因',
    type: [String],
    example: ['密碼長度須為 8 至 128 個字元'],
  })
  reasons!: string[];
}

class ErrorBodyDto {
  @ApiProperty({
    description: '錯誤代碼',
    enum: Object.keys(API_ERRORS),
    example: 'VALIDATION_ERROR',
  })
  code!: ApiErrorCode;

  @ApiProperty({ description: '錯誤說明', example: '輸入資料不正確' })
  message!: string;

  @ApiPropertyOptional({
    description: '只在輸入驗證錯誤時出現，不含輸入的值',
    type: [ErrorDetailDto],
  })
  details?: ErrorDetailDto[];
}

export class ApiErrorDto {
  @ApiProperty({ example: false })
  success!: boolean;

  @ApiProperty({ type: ErrorBodyDto })
  error!: ErrorBodyDto;

  @ApiProperty({
    description: 'API 路由，不含查詢字串',
    example: '/api/v1/auth/register',
  })
  path!: string;

  @ApiProperty({
    description: '回應時間（ISO 8601，UTC）',
    format: 'date-time',
    example: '2026-01-01T00:00:00.000Z',
  })
  timestamp!: string;
}
