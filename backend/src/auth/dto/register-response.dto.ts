import { ApiProperty } from '@nestjs/swagger';

export class RegisteredMemberDto {
  @ApiProperty({
    format: 'uuid',
    example: '3f0c8a52-6a55-4c53-9b0e-0c3f5a1d7e21',
  })
  memberId!: string;

  @ApiProperty({
    description: '正規化後的帳號',
    example: 'player@example.com',
  })
  account!: string;

  @ApiProperty({ example: '王小明' })
  name!: string;

  @ApiProperty({ example: 'ACTIVE' })
  status!: string;

  @ApiProperty({ type: [String], example: ['PLAYER'] })
  roles!: string[];

  @ApiProperty({ format: 'date-time', example: '2026-12-29T07:30:00.000Z' })
  createdAt!: string;
}

export class RegisterResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: '註冊成功' })
  message!: string;

  @ApiProperty({ type: RegisteredMemberDto })
  data!: RegisteredMemberDto;

  @ApiProperty({
    description: '回應時間（ISO 8601，UTC）',
    format: 'date-time',
    example: '2026-12-29T07:30:00.000Z',
  })
  timestamp!: string;
}
