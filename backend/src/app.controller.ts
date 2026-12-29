import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service';
import { HealthResponseDto } from './health-response.dto';

@ApiTags('System')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @ApiOperation({
    summary: '系統健康檢查',
    description: '確認後端 API 服務是否正常運作',
  })
  @ApiOkResponse({ description: '系統正常運作', type: HealthResponseDto })
  getHello() {
    return this.appService.getHealth();
  }
}
