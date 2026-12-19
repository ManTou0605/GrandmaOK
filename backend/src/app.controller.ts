import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiOkResponse } from '@nestjs/swagger';
import { AppService } from './app.service';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService
  ) {}

  @Get('health')
  @ApiOperation({
    summary: '系統健康檢查',
    description: '確認後端 API 服務是否正常運作',
  })
  @ApiOkResponse({
    description: '系統正常運作',
    schema: {
      example: {
        success: true,
        message: 'Grandma OK API is running',
        version: '1.0.0',
        timestamp: '2026-12-17T00:00:00.000Z',
      },
    },
  })
  getHealth() {
    return this.appService.getHealth();
  }
}