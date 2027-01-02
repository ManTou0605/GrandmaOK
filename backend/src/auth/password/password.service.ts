import { Injectable } from '@nestjs/common';
import { argon2id, hash, verify } from 'argon2';
import { AppError } from '../../common/errors/app-error';
import {
  countCodePoints,
  hasLoneSurrogate,
} from '../../common/validation/text';
import { isCommonPassword } from './common-passwords';
import { HashQueue } from './hash-queue';

/** PM 核准的 Argon2id 參數（Q2）。memoryCost 單位為 KiB。 */
const ARGON2_OPTIONS = {
  type: argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** 密碼規則、雜湊與驗證。註冊與日後登入都必須使用此服務，正規化方式才會一致。 */
@Injectable()
export class PasswordService {
  constructor(private readonly queue: HashQueue) {}

  /** 長度以 NFC 正規化後的 Code Point 計算。不做 Trim，空白也是密碼的一部分。 */
  static hasValidLength(password: string): boolean {
    const length = countCodePoints(password.normalize('NFC'));
    return length >= 8 && length <= 128;
  }

  /** 不成對的 surrogate 轉成 UTF-8 時都會變成同一個字元，不同密碼會得到相同結果。 */
  static isWellFormed(password: string): boolean {
    return !hasLoneSurrogate(password);
  }

  /** 拒絕常見密碼，以及與帳號相同的密碼。account 必須已正規化。 */
  assertNotWeak(password: string, account: string): void {
    const normalized = password.normalize('NFC');
    const reasons: string[] = [];
    if (isCommonPassword(normalized)) {
      reasons.push('密碼過於常見，請使用其他密碼');
    }
    if (normalized.toLowerCase() === account) {
      reasons.push('密碼不可與帳號相同');
    }
    if (reasons.length > 0) {
      throw new AppError('VALIDATION_ERROR', [{ field: 'password', reasons }]);
    }
  }

  /** signal 觸發時，等候中的雜湊會取消；已開始的雜湊會執行到結束。 */
  hash(password: string, signal?: AbortSignal): Promise<string> {
    return this.queue.run(
      () => hash(password.normalize('NFC'), ARGON2_OPTIONS),
      signal,
    );
  }

  /** 不符合密碼規則的輸入不可能是正確密碼，直接回傳 false，不占用雜湊資源。 */
  verify(
    passwordHash: string,
    password: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (
      !PasswordService.isWellFormed(password) ||
      !PasswordService.hasValidLength(password)
    ) {
      return Promise.resolve(false);
    }
    return this.queue.run(
      () => verify(passwordHash, password.normalize('NFC')),
      signal,
    );
  }
}
