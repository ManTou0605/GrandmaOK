import { testRun } from './global-setup';

/** 關閉連線，同時釋放測試執行鎖。 */
export default async function globalTeardown(): Promise<void> {
  await testRun.client?.end();
}
