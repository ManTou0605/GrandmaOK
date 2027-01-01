import { connectVerifiedTestDatabase } from './test-database-guard';

/**
 * Jest setupFiles：每個測試檔載入之前執行。
 *
 * Jest 只會等待「匯出為函式」的 setup 檔，因此必須使用 export =。
 * 驗證完成後才設定 DATABASE_URL；失敗時拋出錯誤，測試檔與 AppModule 都不會載入。
 * 這裡的 process.env 是 Jest 提供的副本，不會改變系統或 .env 的設定。
 */
async function setupTestEnv(): Promise<void> {
  delete process.env.DATABASE_URL;

  const { client, url } = await connectVerifiedTestDatabase();
  await client.end();

  process.env.DATABASE_URL = url;

  // 註冊功能在測試中預設關閉，不受 backend/.env 影響；需要的測試必須自行明確啟用
  process.env.REGISTRATION_ENABLED = 'false';
}

export = setupTestEnv;
