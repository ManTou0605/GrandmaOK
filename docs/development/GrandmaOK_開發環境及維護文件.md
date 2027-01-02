# GrandmaOK 開發環境及維護文件

| 項目 | 內容 |
| --- | --- |
| 版本、日期 | V1.0，2027-01-02 |
| 對應程式 | main `efd3d07` |
| 驗證範圍 | 相同的 npm 與 Docker 指令已在 Linux（Node.js 22.24.0、npm 10.9.9、PostgreSQL 17）通過 |

> **Windows 尚未驗收。** 本文件的 PowerShell 指令依專案設定撰寫，沒有在 Windows 執行過。第 11 節是驗收步驟。

## 1. 準備

需要 Git、Node.js 22、npm 10 與 Docker Desktop（使用 Linux 容器）。

所有指令都以專案根目錄為準。**先把第一行換成您的實際路徑**，每次開啟新的 PowerShell 都要重新設定：

```powershell
$ProjectRoot = "C:\path\to\GrandmaOK"   # 換成您的專案位置
Set-Location $ProjectRoot
node -v      # 預期 v22
npm -v       # 預期 10
docker version
```

若 `npm` 因執行原則被封鎖，請改用 `npm.cmd`，不需要修改系統設定。

## 2. 設定檔

```powershell
Set-Location $ProjectRoot
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
if (-not (Test-Path backend\.env.test)) { Copy-Item backend\.env.test.example backend\.env.test }
```

| 檔案 | 用途 | 需要修改 |
| --- | --- | --- |
| `.env` | 開發資料庫的帳號與密碼 | `POSTGRES_PASSWORD` |
| `backend\.env` | 後端設定 | `DATABASE_URL` 的密碼，與上面相同 |
| `backend\.env.test` | 測試資料庫 | 兩處 `CHANGE_ME_TEST_ONLY`，換成同一組測試專用密碼 |

- 密碼放進連線字串時，特殊字元必須做 URL 編碼。
- 三個檔案都已被 Git 忽略，不得提交，也不要貼到對話或 Issue。

## 3. 開發資料庫（Docker PostgreSQL）

```powershell
Set-Location $ProjectRoot
docker compose up -d
docker compose ps          # 等待狀態變成 healthy
```

開發資料庫使用本機的 5433 Port，資料保存在 Docker Volume。`docker compose stop` 會停止並保留資料。**不要使用 `docker compose down -v`，它會刪除資料。**

## 4. 套件與 Prisma Client

```powershell
Set-Location "$ProjectRoot\backend"
npm ci
npx prisma validate
npx prisma generate
```

Prisma Client 不在 Git 中。全新環境或 `schema.prisma` 變更後都要重新產生。

### 建立資料表

**只限全新的空白資料庫：**

```powershell
npx prisma migrate deploy
```

> **既有的開發資料庫尚未核准套用最新 Migration**（`20270101155358_add_member_account_normalization_check`）。核准前請勿對它執行這個指令。任何資料庫都不得使用 `prisma migrate reset` 或 `prisma db push`。

## 5. 啟動開發伺服器

```powershell
Set-Location "$ProjectRoot\backend"
npm run start:dev
```

在另一個視窗確認：

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
```

啟動失敗時，日誌只顯示固定分類，對照表在 `backend/README.md` 的「啟動失敗」。

## 6. 開啟 Swagger 與會員註冊

兩者都預設關閉。在 `backend\.env` 設定需要的項目，再重新啟動：

```dotenv
NODE_ENV=development
SWAGGER_ENABLED=true
REGISTRATION_ENABLED=true
```

API 文件位於 `http://localhost:3000/docs`。正式環境一律關閉，無法以設定開啟。

註冊會寫入開發資料庫。只想測試功能時，請使用第 8 節的 E2E Test。

## 7. 獨立測試資料庫

測試資料庫使用 5434 Port，資料只存在記憶體，與開發資料庫完全分開。

```powershell
Set-Location "$ProjectRoot\backend"
npm run test:db:up         # 啟動並等待就緒
npm run test:db:migrate    # 驗證身分後套用 Migration
npm run test:db:check      # 確認約束、索引與 4 個角色
```

看到「已中止」代表連線目標不是核准的測試資料庫。請修正 `backend\.env.test`，不要修改防呆程式。

## 8. 測試

```powershell
Set-Location "$ProjectRoot\backend"
npx tsc --noEmit -p tsconfig.json
npm run lint
npm test                   # Unit Test，不需要資料庫
npm run test:e2e           # E2E Test，需要第 7 節的測試資料庫
npm run build
```

目前的預期數量是 Unit Test 426 項、E2E Test 341 項。

**Migration 生命週期測試**只能在剛啟動的空白測試資料庫執行，預期 13 項：

```powershell
npm run test:db:down
npm run test:db:up
npm run test:db:lifecycle
```

完成後可以直接執行 E2E Test。全部結束後以 `npm run test:db:down` 移除測試資料庫。

- 同一時間只能執行一個使用測試資料庫的指令。
- 失敗時先保留輸出再重試，不得刪除、跳過或弱化測試。

## 9. 每月安全維護

負責人：後端負責人。風險決策：PM。修復審查：Reviewer。**首次日期：2027-02-02。**

```powershell
Set-Location "$ProjectRoot\backend"
npm ci
npm audit
npm audit --omit=dev
npm audit signatures
npm ls effect mysql2 minimatch glob
npm view prisma dist-tags
npm view "@prisma/config@7" dependencies.effect
npm view jest version
npm view "@nestjs/cli" version
```

| 步驟 | 判斷 |
| --- | --- |
| 1. 比對警示 | 基準是 High 0、Moderate 19、正式依賴 0。有任何增加就逐項確認公告 |
| 2. 檢查簽章 | 不得有 invalid 或 missing |
| 3. 檢查官方修復 | Prisma 7.x 是否有新正式版；Jest 與 NestJS CLI 是否改用已修復的 `glob`、`minimatch` |
| 4. 檢查 Node.js | 確認 Node.js 22 的安全更新。支援到 2027-04-30 |
| 5. 記錄 | 更新《已知限制及風險清單》的評估紀錄 |

**有以下情況時不等下個月，立即評估：** 出現 High 或 Critical、找到可實際利用的路徑、官方發布相容的修復版、受影響套件進入正式依賴，以及公開上線之前。

- **不得直接執行 `npm audit fix` 或 `npm audit fix --force`。** 版本異動必須先提出變更申請，經 PM 核准與 Reviewer 審查。
- 升級 Prisma 時，不得保留 `package.json` 的舊 `overrides`，否則會把較新的依賴降回舊版。移除條件見《Phase A.4.S 整體結案報告》第 8 節。

## 10. D-1、D-2 的 Rollback

兩項都只修改 `backend/package.json` 或 Lockfile，不涉及資料庫與程式碼。合併後以獨立的 Revert Pull Request 復原，不改寫 main 的歷史。

| 項目 | 合併 Commit | 復原後的警示 |
| --- | --- | --- |
| D-2（`minimatch`） | `efd3d07` | 全部 20 Moderate，正式依賴 0 |
| D-1（`effect`、`mysql2`） | `c395801` | **4 個 High 會重新出現**，正式依賴 4 |

```powershell
Set-Location $ProjectRoot
git status                                   # 必須沒有未提交的修改
git fetch origin
git switch -c revert/dependency-d2 origin/main
git revert -m 1 efd3d070393e7dadde5fc1421f63d0a0eb1b45ff
Set-Location backend
npm ci
npx prisma generate
npm run lint
npm test
npm audit
```

- 復原 D-1 時，將 Commit 換成 `c39580116020891e1e7910d39d3a127906ff7e6c`。
- 兩項都要復原時，先 D-2 再 D-1。
- 通過後推送分支並開立 Pull Request，經審查再合併。

2027-01-02 已在拋棄式環境演練三種方式：只復原 D-2、只復原 D-1、兩者都復原。都沒有衝突，安裝、TypeScript、ESLint 與 426 項 Unit Test 都通過。

## 11. Windows 驗收步驟

在 Windows x64 執行，並保留完整輸出：

1. 執行第 1、2 節，記錄 `node -v` 與 `npm -v`。
2. 執行第 4 節的 `npm ci`、`prisma validate`、`prisma generate`。**不要**執行 `migrate deploy`。
3. 執行第 7 節與第 8 節的全部指令。E2E Test 包含真實的 Argon2 雜湊與會員註冊。
4. 執行 `npm audit --omit=dev` 與 `npm audit signatures`。
5. 執行 `npm ls effect mysql2`，預期 3.22.1 與 3.25.0。

Prisma Studio 的驗收必須使用測試資料庫，不可連線開發資料庫。步驟會在執行前另行提供。
