import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiErrorDto } from '../common/dto/api-error.dto';
import { createDisconnectSignal } from '../common/http/disconnect-signal';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { RegisterResponseDto } from './dto/register-response.dto';
import { RegistrationEnabledGuard } from './registration-enabled.guard';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @UseGuards(RegistrationEnabledGuard, ThrottlerGuard)
  @ApiOperation({
    summary: '會員註冊',
    description:
      '建立會員並自動授予 PLAYER 角色。不會自動登入，也不會發放 Token。' +
      '只接受 account、password、name，其他欄位一律拒絕。',
  })
  @ApiCreatedResponse({ description: '註冊成功', type: RegisterResponseDto })
  @ApiResponse({
    status: 400,
    description: 'VALIDATION_ERROR、BAD_REQUEST',
    type: ApiErrorDto,
  })
  @ApiResponse({
    status: 409,
    description: 'ACCOUNT_ALREADY_EXISTS',
    type: ApiErrorDto,
  })
  @ApiResponse({
    status: 413,
    description: 'PAYLOAD_TOO_LARGE',
    type: ApiErrorDto,
  })
  @ApiResponse({
    status: 429,
    description: 'TOO_MANY_REQUESTS，Retry-After 為可再次嘗試的秒數',
    type: ApiErrorDto,
  })
  @ApiResponse({
    status: 500,
    description: 'ROLE_NOT_CONFIGURED、INTERNAL_ERROR',
    type: ApiErrorDto,
  })
  @ApiResponse({
    status: 503,
    description: 'SERVER_BUSY、SERVICE_UNAVAILABLE',
    type: ApiErrorDto,
  })
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<RegisterResponseDto> {
    const data = await this.authService.register(
      dto,
      createDisconnectSignal(response),
    );
    return {
      success: true,
      message: '註冊成功',
      data,
      timestamp: new Date().toISOString(),
    };
  }
}
