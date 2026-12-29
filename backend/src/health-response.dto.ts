import { ApiProperty } from '@nestjs/swagger';

/** Health Check 回應的 Swagger 型別，只供文件使用，不影響實際回應。 */
export class HealthResponseDto {
  @ApiProperty({ description: '服務是否正常', example: true })
  success!: boolean;

  @ApiProperty({
    description: '狀態訊息',
    example: 'Grandma OK API is running',
  })
  message!: string;

  @ApiProperty({ description: 'API 版本', example: '1.0.0' })
  version!: string;

  @ApiProperty({
    description: '回應時間（ISO 8601，UTC）',
    format: 'date-time',
    example: '2026-01-01T00:00:00.000Z',
  })
  timestamp!: string;
}
