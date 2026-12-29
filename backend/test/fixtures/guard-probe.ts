import { writeFileSync } from 'node:fs';

// 只由 test-database.e2e-spec.ts 啟動的子程序載入。
// 此檔一被載入就會留下記錄，用來證明防呆失敗時測試檔不會載入。
writeFileSync(
  process.env.GUARD_PROBE_FILE as string,
  JSON.stringify({ usesTestUrl: process.env.DATABASE_URL?.includes(':5434/') }),
);

it('should load after the guard has passed', () => {
  expect(process.env.DATABASE_URL).toBe(process.env.DATABASE_URL_TEST);
});
