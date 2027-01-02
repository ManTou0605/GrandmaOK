const NON_PRODUCTION_ENVIRONMENTS = ['development', 'test'];

/**
 * 只能在非正式環境開啟的功能，預設關閉（Fail-Closed）。兩個條件必須同時成立：
 * 1. NODE_ENV 明確為 development 或 test。
 * 2. 功能的環境變數明確為 true。
 * 只忽略大小寫與前後空白；production、未設定、空字串與其他值一律關閉。
 */
export function isEnabledOutsideProduction(
  nodeEnv: string | undefined,
  flag: string | undefined,
): boolean {
  return (
    NON_PRODUCTION_ENVIRONMENTS.includes(normalize(nodeEnv)) &&
    normalize(flag) === 'true'
  );
}

function normalize(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}
