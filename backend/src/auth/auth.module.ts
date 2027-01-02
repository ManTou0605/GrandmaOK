import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppConfig } from '../config/app.config';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { HashQueue } from './password/hash-queue';
import { PasswordService } from './password/password.service';

@Module({
  imports: [
    PrismaModule,
    // 只提供設定；沒有註冊全域 Guard，因此不會限制 Health Check 與其他 API
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => [
        {
          limit: config.registerThrottleLimit,
          ttl: config.registerThrottleTtlMs,
        },
      ],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    PasswordService,
    {
      provide: HashQueue,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new HashQueue({
          maxConcurrency: config.hashMaxConcurrency,
          maxQueue: config.hashMaxQueue,
          queueTimeoutMs: config.hashQueueTimeoutMs,
        }),
    },
  ],
})
export class AuthModule {}
