export const API_PREFIX = 'api/v1';
export const HEALTH_ROUTE = `/${API_PREFIX}/health`;
export const REGISTER_ROUTE = `/${API_PREFIX}/auth/register`;

/** 可以出現在日誌與錯誤回應的路由。 */
const KNOWN_ROUTES = [HEALTH_ROUTE, REGISTER_ROUTE];
const UNKNOWN_ROUTE = 'unknown';

/**
 * 將請求網址轉成安全的路由名稱。回傳值一律取自允許清單，
 * 因此查詢字串、路徑參數與未定義的網址都不會輸出。新增 API 時必須同步加入清單。
 */
export function toSafeRoute(url: string): string {
  const path = url.split(/[?#]/, 1)[0].toLowerCase().replace(/\/$/, '');
  return KNOWN_ROUTES.find((route) => route === path) ?? UNKNOWN_ROUTE;
}
