<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## 全新環境初始化

Windows PowerShell 步驟、每月安全維護與 Rollback 見[開發環境及維護文件](../docs/development/GrandmaOK_開發環境及維護文件.md)。

需要 Node.js 22、npm 10 與 Docker。

### 1. 啟動開發資料庫

在專案根目錄，將 `.env.example` 複製為 `.env` 並填入自己的密碼，再執行：

```bash
docker compose up -d
```

開發資料庫使用本機的 5433 Port。

### 2. 設定後端環境變數

將 `backend/.env.example` 複製為 `backend/.env`，再換成自己的設定。`.env` 已被 Git 忽略，不得將真實的環境變數提交至 Git。

```dotenv
# 以下為假值，請換成根目錄 .env 的設定
DATABASE_URL="postgresql://<使用者>:<密碼>@localhost:5433/<資料庫>"
PORT=3000
NODE_ENV=development
SWAGGER_ENABLED=false
```

| 變數 | 必要 | 說明 |
| --- | --- | --- |
| `DATABASE_URL` | 是 | PostgreSQL 連線字串。產生 Prisma Client 與啟動後端都需要；密碼含特殊字元時須做 URL 編碼 |
| `PORT` | 否 | 後端 Port，預設 3000 |
| `NODE_ENV` | 建議 | 本機使用 `development`；正式環境使用 `production` |
| `SWAGGER_ENABLED` | 否 | 設為 `true` 才會開放 API 文件，且只在 `NODE_ENV` 為 `development` 或 `test` 時有效 |
| `REGISTRATION_ENABLED` | 否 | 設為 `true` 才會開放會員註冊，且只在 `NODE_ENV` 為 `development` 或 `test` 時有效 |
| 其他設定 | 否 | 流量、雜湊與反向代理設定見「會員註冊 API」 |

### 3. 安裝套件並產生 Prisma Client

以下指令都在 `backend/` 執行：

```bash
npm ci
npx prisma generate
```

- Prisma Client 不在 Git 中。全新環境或 `schema.prisma` 變更後，都必須重新產生，否則建置會失敗。
- `prisma generate` 不會連線資料庫，但缺少 `DATABASE_URL` 時會失敗。只需要建置的環境可以使用假的連線字串。

### 4. 建立資料表（必須先取得 PM 核准）

| 資料庫 | Migration 授權 |
| --- | --- |
| 測試（5434 Port） | 已核准，只能使用 `npm run test:db:migrate` |
| 開發（5433 Port） | **尚未核准**，全新的空白資料庫也一樣 |
| 正式（尚未建置） | **尚未核准** |

`npx prisma migrate deploy` 會使用 `backend/.env` 的連線，也就是開發資料庫。**取得核准前不要執行。** 核准前請使用測試資料庫驗證功能。申請方式與唯讀檢查見[開發環境及維護文件](../docs/development/GrandmaOK_開發環境及維護文件.md)第 4 節。

## 開發模式

```bash
npm run start:dev
```

### 開啟 API 文件（Swagger）

Swagger 預設關閉。在本機的 `backend/.env` 同時設定以下兩項，再重新啟動後端：

```dotenv
NODE_ENV=development
SWAGGER_ENABLED=true
```

啟動後可在 `http://localhost:3000/docs` 查看 API 文件。OpenAPI 文件位於 `/docs-json` 與 `/docs-yaml`。

- `NODE_ENV` 必須是 `development` 或 `test`，`SWAGGER_ENABLED` 必須是 `true`。任一項未設定、空白或為其他值，Swagger 都會關閉。
- 正式環境（`NODE_ENV=production`）一律關閉，設定 `SWAGGER_ENABLED=true` 也無法開啟。
- 關閉時，所有文件路徑與靜態資源都會回傳 404。

## 正式模式建置與啟動

```bash
npm run build
npm run start:prod
```

建置結果必須包含 `dist/main.js`，`start:prod` 會執行這個檔案。

啟動後，`GET http://localhost:3000/api/v1/health` 應回傳 HTTP 200。

`start:prod` 不會自動設定 `NODE_ENV`，正式環境請自行設定 `NODE_ENV=production`。

`prisma7.config.ts` 只供 Prisma CLI 使用，已在 `tsconfig.build.json` 排除。若把 `src` 以外的 TypeScript 檔案加入建置，輸出會變成 `dist/src/main.js`，正式模式將無法啟動。

### 啟動失敗

缺少設定、資料庫無法連線或 Port 已被使用時，後端會關閉已建立的資料庫連線，並以結束代碼 1 結束。關閉超過 5 秒沒有回應時，會強制結束。

錯誤訊息、stack 與錯誤物件的其他內容可能含有連線字串或密碼，因此日誌只顯示固定的分類：

```text
[Bootstrap] 後端啟動失敗（階段：init）：DatabaseNotReachable：資料庫未啟動，或 Host、Port 錯誤
```

| 階段 | 內容 |
| --- | --- |
| `create` | 建立應用程式與 Provider，例如讀取 `DATABASE_URL` |
| `init` | 執行各模組的初始化，例如連線資料庫 |
| `listen` | 開始監聽 `PORT` |

| 分類 | 原因 |
| --- | --- |
| `DATABASE_URL_MISSING` | 沒有設定 `DATABASE_URL` |
| `ERR_INVALID_URL` | `DATABASE_URL` 格式錯誤，或密碼的特殊字元沒有做 URL 編碼 |
| `DatabaseNotReachable` | 資料庫未啟動，或 Host、Port 錯誤 |
| `AuthenticationFailed` | 資料庫帳號或密碼錯誤 |
| `DatabaseDoesNotExist`、`DatabaseAccessDenied` | 資料庫不存在，或帳號沒有權限 |
| `EADDRINUSE` | `PORT` 已被其他程式使用 |
| 環境變數名稱，例如 `TRUST_PROXY` | 該設定的值不合法 |
| `UNKNOWN` | 不在允許清單中的錯誤 |

完整清單見 `src/startup-error.ts`。看到 `UNKNOWN` 時，請依階段縮小範圍，在本機重現後排查。

#### 日誌安全規則

- 所有日誌都經過 `src/safe-logger.ts`，包含 NestJS 自己輸出的錯誤。
- `error`、`warn`、`fatal` 層級的內容一律隱藏，只顯示上述分類。
- API 執行期間的錯誤由 `AllExceptionsFilter` 處理，只記錄 HTTP Method、安全的路由名稱、狀態碼、錯誤代碼、固定分類與 Request ID。
- `log`、`debug`、`verbose` 層級保持原樣，例如路由載入與資料庫連線狀態。**不得用這些層級輸出連線字串、密碼或錯誤物件。**
- 新增分類時，只能比對錯誤類別與完全相等的代碼，並使用固定的說明文字。

## 會員註冊 API

`POST /api/v1/auth/register` 建立會員並自動授予 PLAYER，不會自動登入。完整規格見[會員註冊 API 技術文件](../docs/api/GrandmaOK_會員註冊API_技術文件.md)。

**預設關閉。** Email Verification 完成前只供本機與測試環境使用。

**啟用前必須確認**開發資料庫已取得 PM 的 Migration 授權，並通過[唯讀檢查](../docs/development/GrandmaOK_開發環境及維護文件.md)（第 4.3 節）。目前尚未授權，因此請保持關閉，並以 `npm run test:e2e` 驗證註冊功能。程式啟動時不會檢查資料庫約束。

符合條件後，在 `backend/.env` 同時設定以下兩項，再重新啟動後端：

```dotenv
NODE_ENV=development
REGISTRATION_ENABLED=true
```

- 關閉時，任何內容都回傳 404，不會查詢資料庫或執行雜湊，Swagger 也不會列出此 API。
- 正式環境（`NODE_ENV=production`）一律關閉，設定 `REGISTRATION_ENABLED=true` 也無法開啟。
- 啟動日誌會顯示「會員註冊 API：已關閉」或「已啟用」。

### 設定

所有設定集中在 `src/config/app.config.ts`，啟動時檢查，不合法就拒絕啟動。

| 變數 | 預設 | 範圍 | 說明 |
| --- | --- | --- | --- |
| `REGISTER_THROTTLE_LIMIT` | 20 | 1～10000 | 每個 IP 在期間內的註冊請求上限 |
| `REGISTER_THROTTLE_TTL_MS` | 60000 | 1000～3600000 | 流量計算期間（毫秒） |
| `HTTP_BODY_LIMIT` | 16384 | 4096～1048576 | 所有 API 的 Request Body 上限（位元組） |
| `PASSWORD_HASH_MAX_CONCURRENCY` | 4 | 1～16 | 同時執行的雜湊數量，每個約使用 19 MiB |
| `PASSWORD_HASH_MAX_QUEUE` | 50 | 0～1000 | 等候雜湊的數量上限 |
| `PASSWORD_HASH_QUEUE_TIMEOUT_MS` | 5000 | 100～30000 | 等候雜湊的時間上限（毫秒） |
| `TRUST_PROXY` | 空白 | 明確的 IP 或 CIDR | 信任的反向代理，以逗號分隔 |

- `TRUST_PROXY` 空白時不採用 `X-Forwarded-For`。不接受 `true`、數字、`loopback` 等別名，也不接受大於 IPv4 `/8`、IPv6 `/32` 的網段。
- 流量次數與雜湊佇列都存在單一程序的記憶體，部署多個程序時會各自計算。
- 雜湊使用 Node.js 的執行緒池，預設 4 條。`PASSWORD_HASH_MAX_CONCURRENCY` 超過 `UV_THREADPOOL_SIZE` 時不會更快。

- `PASSWORD_HASH_QUEUE_TIMEOUT_MS` 的 5 秒只適用開發與測試環境，正式環境上線前須依主機效能另行驗收。

### 斷線與重試

| 斷線時間 | 會員 | 以相同帳號重試 |
| --- | --- | --- |
| Transaction 開始前（等候或執行雜湊期間） | 不建立 | 可以正常註冊 |
| Transaction 開始後 | 不會因斷線主動取消交易。提交成功才會建立；失敗則全部復原 | 提交成功時回 409 `ACCOUNT_ALREADY_EXISTS`；失敗時可以正常註冊 |

客戶端沒有收到回應時，無法得知屬於哪一種情況。重試得到 409 時，代表帳號已存在，可能是前一次請求已成功，也可能是其他人註冊，不可直接視為註冊成功。

### 開發規則

- 框架的 4xx 例外保留原本的狀態碼。401、403、409 等沒有專屬代碼的錯誤，`error.code` 暫時是 `BAD_REQUEST`，客戶端必須以 HTTP 狀態碼判斷。新增公開代碼須先經 PM 核准。
- 註冊 API 的 Body 解析錯誤統一回 400。其他 API 預設保留原本的狀態碼，例如不支援的編碼回 415。
- Request Body 一律使用帶有 class-validator 裝飾器的 DTO。未定義的欄位會在轉換前被拒絕，允許的欄位由裝飾器自動取得。這項檢查只涵蓋最外層，新增巢狀 DTO 時必須另外處理。
- 錯誤一律使用 `AppError` 與 `src/common/errors/app-error.ts` 的固定代碼。新增 API 時，必須將路由加入 `src/common/http/routes.ts`，否則日誌只會顯示 `unknown`。
- 密碼的雜湊與驗證一律使用 `PasswordService`，帳號一律使用 `normalizeAccount()`。
- 判斷唯一性衝突必須使用 `isUniqueViolation()` 並指定索引名稱，不可只檢查 `P2002`。
- 不得將 Prisma 錯誤、Request Body、密碼或雜湊寫入日誌。CHECK 約束的錯誤會附上整列資料，包含密碼雜湊。

## 會員帳號的資料庫約束

`members.account` 由 `members_account_normalized_ck` 限制，只接受**可見的 ASCII 字元，且不含大寫字母**。空字串、任何空白、控制字元與非 ASCII 字元都會被拒絕（PostgreSQL 錯誤碼 `23514`）。

- 資料庫不檢查 Email 格式，也不合併 Gmail 別名。程式必須先正規化並驗證，再寫入資料庫。
- Prisma Schema 無法表達 CHECK，Partial Unique Index 則以 `partialIndexes` 預覽功能宣告。因此 `prisma migrate diff` 沒有差異，不代表約束都存在。請使用 `test:db:check`。
- 不得以 `prisma db push` 或自動產生的 Migration 取代 `role_grants_active_member_role_uq`。

## 程式碼檢查

以下指令在 Windows 與 Linux 相同：

| 指令 | 用途 | 修改檔案 |
| --- | --- | --- |
| `npm run lint` | 檢查 ESLint 規則與 Prettier 格式。有任何錯誤或警告就會失敗，提交前與 CI 都使用此指令 | 否 |
| `npm run lint:fix` | 執行相同的檢查，並自動修復可修復的問題 | 是 |
| `npm run format` | 只以 Prettier 重新排版 | 是 |

- 檢查範圍是 `src` 與 `test` 內的所有 TypeScript 檔案，只排除 `src/generated/prisma`。
- `src/generated/prisma` 由 `prisma generate` 產生，不在 Git 中，每次產生都會覆蓋，因此不檢查也不排版。排除設定位於 `eslint.config.mjs` 與 `.prettierignore`，不得加入手寫程式。
- 執行前必須先產生 Prisma Client，否則型別檢查規則會回報錯誤。

## 測試

### Unit Test

不需要資料庫：

```bash
npm test
```

### E2E Test

E2E Test 只使用獨立的測試資料庫，不會連線開發資料庫，也不需要修改 `backend/.env`。

| | 開發 | 測試 |
| --- | --- | --- |
| Compose 檔 | `compose.yaml` | `compose.test.yaml` |
| 本機 Port | 5433 | 5434 |
| 資料庫與帳號 | `grandmaok` | `grandmaok_test` |
| 資料保存 | Docker Volume | 記憶體，停止後消失 |
| 設定檔 | `backend/.env` | `backend/.env.test` |

**第一次使用**，先在 `backend/` 建立測試設定檔：

```powershell
# Windows PowerShell
Copy-Item .env.test.example .env.test
```

```bash
# Linux、macOS
cp .env.test.example .env.test
```

開啟 `.env.test`，將兩處 `CHANGE_ME_TEST_ONLY` 換成同一組測試專用密碼。此檔案已被 Git 忽略，不得提交。

**執行測試**，以下指令在 Windows 與 Linux 相同：

```bash
npm run test:db:up        # 啟動測試資料庫，並等待就緒
npm run test:db:migrate   # 驗證身分並完成套用前檢查後，套用 Migration
npm run test:e2e          # 執行 E2E Test
npm run test:db:down      # 停止並移除測試資料庫
```

`npm run test:db:check` 可單獨檢查測試資料庫的身分、Migration、約束與角色 Seed，不會修改資料。

- 每次重新啟動測試資料庫，或取得含有新 Migration 的程式後，都要再執行一次 `test:db:migrate`。
- 若修改 `.env.test` 的密碼，須先執行 `test:db:down` 再重新啟動。
- 看到「已中止」代表連線目標不是核准的測試資料庫。請修正 `.env.test`，不要修改防呆程式。
- 同一時間只能有一個 E2E 測試或 `test:db:migrate` 程序，後啟動的會直接中止。
- 不得對任何資料庫使用 `prisma migrate reset` 或 `prisma db push`。

**套用前檢查**：`test:db:migrate` 會先檢查失敗的 Migration、未正規化的會員帳號，以及正規化後重複的帳號。有任何問題就中止，只列出 `member_id`，不會自動修正資料。

**結構驗證**：`test/utils/verify-test-schema.ts` 會比對 6 個 CHECK Constraint、2 個 Unique Index 與 4 個角色的實際內容，不只比對名稱。新增或修改約束時，必須同步更新其中的預期定義；升級 PostgreSQL 主要版本時必須重新確認。

**Migration 生命週期測試**，只能在剛啟動的空白測試資料庫執行：

```bash
npm run test:db:down
npm run test:db:up
npm run test:db:lifecycle   # 升級、拒絕不相容資料、失敗回復與重新套用
```

完成後，資料庫已套用全部 Migration，可以直接執行 `test:e2e`。中途失敗時，請重新執行以上三個指令。

**以程式執行 Migration**，只能使用 `test/utils/verified-session.ts` 的 `VerifiedTestSession`：

- `VerifiedTestSession.open()` 會驗證 URL 與伺服器身分，並將連線與 URL 綁定。執行 Migration 的函式只接受這個 Session，不接受 URL、連線或設定檔。
- 異動前會再次確認 Session 有效、這條連線持有執行鎖，以及 Prisma 回報的實際目標。任何一項不符都不會啟動異動指令。
- 略過套用前檢查、標記回復與套用舊版 Migration，只能在由空白開始的可拋棄測試資料庫執行。
- 不得自行以 `spawn` 執行 Prisma 的異動指令。

**在 E2E 測試中建立與清理資料**，使用 `test/utils/db-cleaner.ts`：

1. 用 `TestRun.createAccount()` 產生帳號，並在建立資料後，立即以 `TestRun.register()` 登記會員、授權與稽核紀錄的 ID。
2. 測試結束時，把同一組 ID 交給 `cleanupTestData()`。只會刪除清單中的 ID；有未登記、不存在、歸屬不符或仍被參照的資料時，全部復原並回報錯誤。
3. 若 API 只回傳 `member_id`，先用已驗證的測試連線查詢，確認授權與稽核紀錄的筆數及內容都符合預期，再登記這些 ID。不得把查到的所有關聯資料直接登記。會員註冊的測試請使用 `test/utils/registration-data.ts`。

**註冊功能的 E2E 測試**，使用 `test/utils/registration-app.ts` 的 `createApp(ENABLED)`。註冊在測試中預設關閉，不受 `backend/.env` 影響，必須明確啟用。

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
