import { Global, Module } from '@nestjs/common';
import { AppConfig } from './app.config';

/** ConfigModule.forRoot() 已先將 .env 載入 process.env，系統環境變數優先。 */
@Global()
@Module({
  providers: [
    { provide: AppConfig, useFactory: () => new AppConfig(process.env) },
  ],
  exports: [AppConfig],
})
export class AppConfigModule {}
