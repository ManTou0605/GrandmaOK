import { type CanActivate, Injectable } from '@nestjs/common';
import { AppError } from '../common/errors/app-error';
import { AppConfig } from '../config/app.config';

/** 註冊功能關閉時回傳 404（CR-011）。必須是第一個 Guard，才不會計入流量或執行其他處理。 */
@Injectable()
export class RegistrationEnabledGuard implements CanActivate {
  constructor(private readonly config: AppConfig) {}

  canActivate(): boolean {
    if (!this.config.registrationEnabled) {
      throw new AppError('NOT_FOUND');
    }
    return true;
  }
}
