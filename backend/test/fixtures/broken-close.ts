import { NestApplicationContext } from '@nestjs/core';

/**
 * 由 bootstrap.e2e-spec.ts 在載入 main.js 之前載入，模擬關閉資源失敗。
 * 檔名不符合 testRegex，正常執行 E2E 時不會被當成測試。
 */
const { BROKEN_CLOSE, BROKEN_CLOSE_MESSAGE } = process.env;

NestApplicationContext.prototype.close = () => {
  if (BROKEN_CLOSE === 'reject') {
    return Promise.reject(new Error(BROKEN_CLOSE_MESSAGE));
  }
  // 保留一個未關閉的資源，且永遠不回應
  setInterval(() => undefined, 1000);
  return new Promise<void>(() => undefined);
};
