import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  isValidAccount,
  normalizeAccount,
} from '../../common/validation/account';
import { Check } from '../../common/validation/check.decorator';
import {
  countCodePoints,
  hasControlCharacter,
  hasLoneSurrogate,
} from '../../common/validation/text';
import { PasswordService } from '../password/password.service';

/** 只轉換字串；其他型別保持原樣，由驗證拒絕。 */
function TransformText(transform: (value: string) => string) {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? transform(value) : value,
  );
}

/** 每個欄位只回報第一個原因。裝飾器由下往上執行，因此長度檢查放在最下方。 */
export class RegisterDto {
  @ApiProperty({
    description:
      '登入帳號（Email）。去除前後空白並轉為小寫，只接受 ASCII 字元，最多 254 個字元',
    format: 'email',
    maxLength: 254,
    example: 'player@example.com',
  })
  @TransformText(normalizeAccount)
  @Check(
    'account',
    isValidAccount,
    '帳號須為有效的 Email，且不可含空白或非 ASCII 字元',
  )
  account!: string;

  @ApiProperty({
    description:
      '密碼，8 至 128 個字元。前後空白視為密碼的一部分；不可使用常見密碼或與帳號相同',
    format: 'password',
    minLength: 8,
    maxLength: 128,
    example: '<8 至 128 字元>',
  })
  @Check(
    'passwordWellFormed',
    (value) => PasswordService.isWellFormed(value),
    '密碼含有無法辨識的字元',
  )
  @Check(
    'passwordLength',
    (value) => PasswordService.hasValidLength(value),
    '密碼長度須為 8 至 128 個字元',
  )
  password!: string;

  @ApiProperty({
    description: '姓名，去除前後空白後 1 至 100 個字元，不可含控制字元',
    minLength: 1,
    maxLength: 100,
    example: '王小明',
  })
  @TransformText((value) => value.trim())
  @Check(
    'nameCharacters',
    (value) => !hasControlCharacter(value) && !hasLoneSurrogate(value),
    '姓名含有無法使用的字元',
  )
  @Check(
    'nameLength',
    (value) => value !== '' && countCodePoints(value) <= 100,
    '姓名長度須為 1 至 100 個字元',
  )
  name!: string;
}
