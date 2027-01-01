import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Module({
  //providers	將 PrismaService 註冊給 DI Container 管理;exports	允許匯入 PrismaModule 的其他模組使用 PrismaService
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
