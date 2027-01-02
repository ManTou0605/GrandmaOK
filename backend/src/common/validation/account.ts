import { isEmail } from 'class-validator';

const MAX_ACCOUNT_LENGTH = 254;

/** 與資料庫的 members_account_normalized_ck 相同範圍：可見的 ASCII 字元。 */
const VISIBLE_ASCII = /^[\x21-\x7e]+$/;

/**
 * 帳號正規化，註冊與日後登入共用。
 *
 * 必須先確認為 ASCII 才能轉小寫：Kelvin 符號（U+212A）轉小寫後會變成一般的 k，
 * 先轉小寫會讓兩個不同的輸入變成同一個帳號。非 ASCII 的值保持原樣，交由 isValidAccount 拒絕。
 * 不合併 Gmail 的句點與 + 別名。
 */
export function normalizeAccount(value: string): string {
  const trimmed = value.trim();
  return VISIBLE_ASCII.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

/** 檢查正規化後的帳號。 */
export function isValidAccount(value: string): boolean {
  return (
    VISIBLE_ASCII.test(value) &&
    value.length <= MAX_ACCOUNT_LENGTH &&
    isEmail(value)
  );
}
