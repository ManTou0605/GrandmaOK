import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

//   Dependency Injection
  constructor(configService: ConfigService) {
    const adapter = new PrismaPg({
      connectionString:
        configService.getOrThrow<string>('DATABASE_URL'),
    });

    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
    await this.$queryRaw`SELECT 1`;

    this.logger.log('PostgreSQL connected successfully');
  }

  async onModuleDestroy() {
    await this.$disconnect();

    this.logger.log('PostgreSQL disconnected');
  }
}