# GrandmaOK 會員註冊 API 技術文件

| 項目 | 內容 |
| --- | --- |
| 版本、日期 | V1.0，2027-01-02 |
| 對應程式 | main `efd3d07`（Phase A.4.2，PR #22） |
| 設計圖 | AD11、SD15、CD09、ER02、ER08、SA05 |
| 狀態 | 後端已完成，**只能在開發與測試環境開放** |

環境設定與測試指令見《開發環境及維護文件》，環境變數的完整說明見 `backend/README.md`。

## 1. Request、Response 與錯誤代碼

### Request

```http
POST /api/v1/auth/register
Content-Type: application/json

{ "account": "player@example.com", "password": "<8 至 128 字元>", "name": "王小明" }
```

| 欄位 | 型別 | 規則 |
| --- | --- | --- |
| `account` | string | Email。去除前後空白並轉小寫，只接受可見 ASCII 字元，最多 254 字元 |
| `password` | string | 8 至 128 個字元。不會去除空白 |
| `name` | string | 去除前後空白後 1 至 100 個字元，不可含控制字元 |

三個欄位都必填，不接受其他欄位。姓名與密碼的長度以 Unicode Code Point 計算，一個 emoji 通常算一個字元，組合 emoji 會算多個。

### 成功：201

```json
{
  "success": true,
  "message": "註冊成功",
  "data": {
    "memberId": "bef31b15-c0ee-4999-b76f-7b46dff21f69",
    "account": "player@example.com",
    "name": "王小明",
    "status": "ACTIVE",
    "roles": ["PLAYER"],
    "createdAt": "2027-01-02T08:34:29.305Z"
  },
  "timestamp": "2027-01-02T08:34:29.318Z"
}
```

不會自動登入，也不會發放 Token。回應不含密碼或雜湊。

### 錯誤格式

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "輸入資料不正確",
    "details": [{ "field": "body", "reasons": ["包含未定義的欄位"] }]
  },
  "path": "/api/v1/auth/register",
  "timestamp": "2027-01-02T08:34:29.334Z"
}
```

`details` 只在驗證錯誤時出現。每個欄位只回報第一個原因，原因都是固定文字。

| HTTP | `error.code` | 發生時機 | 對外訊息 |
| --- | --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 欄位不合規、含未定義的欄位、弱密碼 | 輸入資料不正確 |
| 400 | `BAD_REQUEST` | JSON 無法解析、不支援的編碼 | 請求格式不正確 |
| 404 | `NOT_FOUND` | 註冊功能未開放，或網址不存在 | 找不到資源 |
| 409 | `ACCOUNT_ALREADY_EXISTS` | 帳號已存在 | 此帳號已被註冊 |
| 413 | `PAYLOAD_TOO_LARGE` | Body 超過 16 KB | 請求內容過大 |
| 429 | `TOO_MANY_REQUESTS` | 超過流量限制，附 `Retry-After`（秒） | 請求次數過多，請稍後再試 |
| 500 | `ROLE_NOT_CONFIGURED` | 資料庫沒有 PLAYER 角色 | 系統發生錯誤，請稍後再試 |
| 500 | `INTERNAL_ERROR` | 未預期的錯誤 | 系統發生錯誤，請稍後再試 |
| 503 | `SERVER_BUSY` | 雜湊佇列已滿，或等候逾時 | 系統忙碌中，請稍後再試 |
| 503 | `SERVICE_UNAVAILABLE` | 無法連線資料庫 | 服務暫時無法使用，請稍後再試 |

404 的 `path` 一律是 `unknown`，因此無法從回應判斷功能是停用還是不存在。

## 2. 欄位驗證

`StrictValidationPipe` 分兩層檢查：

1. **原始欄位 Allowlist（CR-019）。** 在轉換前檢查 JSON 最外層的欄位，只允許 DTO 中帶有 class-validator 裝飾器的欄位。這一層能擋下 `__proto__`、`constructor`、`toString` 等在轉換後看不到的欄位。
2. **轉換後的 `whitelist` 與 `forbidNonWhitelisted`。** 由 class-validator 再檢查一次。

- 未定義的欄位名稱也是使用者輸入，因此錯誤只回報 `field: "body"`，不回傳名稱。
- Body 是陣列時回報「必須是 JSON 物件」。
- **第一層只檢查最外層。** 巢狀物件目前只有第二層保護，開發第一個巢狀 DTO 前必須補強。

## 3. Email 正規化

1. 去除前後空白。
2. 確認全部是可見 ASCII 字元（`!` 到 `~`）。
3. 轉成小寫。
4. 檢查 Email 格式與長度。

必須先確認 ASCII 再轉小寫。Kelvin 符號（U+212A）轉小寫後會變成一般的 `k`，順序相反會讓不同的輸入變成同一個帳號。

- 中文網域、全形字元與零寬空白都會被拒絕。
- 不合併 Gmail 的句點與 `+` 別名。
- 資料庫的 `members_account_normalized_ck` 是第二層保護，但它不檢查 Email 格式。
- 日後的登入必須使用同一個 `normalizeAccount()`。

## 4. 密碼

| 項目 | 規則 |
| --- | --- |
| 正規化 | NFC。組合方式不同但看起來相同的字元，視為同一個密碼 |
| 長度 | 8 至 128 個 Code Point |
| 字元 | 不強制大小寫、數字或符號；拒絕不成對的 surrogate |
| 弱密碼 | 比對內建的 38,451 筆常見密碼，不分大小寫；不可與帳號相同。不會傳送至外部服務 |
| 雜湊 | Argon2id，記憶體 19456 KiB、2 次、平行度 1，每次使用隨機 salt |

弱密碼在查詢資料庫與雜湊之前檢查。雜湊與驗證一律使用 `PasswordService`。

## 5. 資源保護與斷線

| 保護 | 預設 | 說明 |
| --- | --- | --- |
| 流量限制 | 每個 IP 每 60 秒 20 次 | 在欄位驗證與雜湊之前執行 |
| Body 上限 | 16 KB | 適用所有 API |
| 同時雜湊 | 4 個 | 每個約使用 19 MiB |
| 等候雜湊 | 50 個、5 秒 | 超過時回 503，雜湊不會開始 |
| 信任代理 | 無 | 沒有設定 `TRUST_PROXY` 時，忽略 `X-Forwarded-For` |

流量計數與佇列都在單一程序的記憶體，重新啟動就歸零，多個程序會各自計算。

**JSON 無法解析的請求不計入流量限制。** 解析在流量檢查之前執行，因此這類請求一律回 400，不會變成 429。已實測 30 次（日誌 28）。它們不會查詢資料庫或執行雜湊，影響見第 11 節。

### 斷線

| 斷線時間 | 結果 |
| --- | --- |
| 等候雜湊期間 | 立即離開佇列，不建立會員 |
| 雜湊執行期間 | 雜湊會執行到結束並占用名額，之後不建立會員 |
| Transaction 開始後 | **不會因斷線主動取消交易。** 交易照常提交或復原 |

**只有交易成功提交時，重新註冊才會因帳號已存在而回傳 409。** 交易失敗會全部復原，可以重新註冊。

客戶端沒有收到回應時，無法得知是哪一種情況。重試得到 409 只代表帳號已存在，也可能是其他人註冊的，不可直接視為註冊成功。

## 6. Transaction 與重複帳號

以下動作在同一個 Transaction，任何一項失敗就全部復原：

1. 查詢 PLAYER 角色。
2. 建立 `members`，狀態為 `ACTIVE`。
3. 建立 `role_grants`，狀態為 `ACTIVE`。
4. 建立 `audit_logs`。

雜湊在 Transaction 之外完成，不會占用資料庫連線。

**重複帳號有兩個檢查點。** 雜湊前的查詢只用來快速回覆；真正保證唯一的是資料庫的 `members_account_key`。多個請求同時註冊相同帳號時，只有一個會成功，其他回 409。程式只認定這個索引的衝突為重複帳號，其他唯一性衝突一律視為內部錯誤。

## 7. PLAYER 授權與稽核

| 欄位 | 內容 |
| --- | --- |
| `actor_id` | 新會員本人 |
| `grant_id` | 剛建立的授權 |
| `application_id` | NULL，不是經由申請取得 |
| `action` | `GRANT_DEFAULT_PLAYER` |
| `reason` | `AUTO_GRANT:SELF_REGISTRATION` |
| `created_at` | 與 `members.created_at`、`role_grants.granted_at` 完全相同 |

客戶端無法指定角色，傳入 `role`、`roles` 或 `status` 會回 400。

## 8. Request ID、日誌與 Exception Filter

- **Request ID：** 每個回應都有 `X-Request-Id`，由伺服器產生，不採用外部傳入的值。
- **Exception Filter：** `AllExceptionsFilter` 將所有錯誤轉成第 1 節的格式，不輸出例外訊息、stack 或資料庫錯誤。
- **日誌：** 只記錄 Method、安全的路由名稱、狀態碼、錯誤代碼、固定分類與 Request ID，例如：

```text
POST /api/v1/auth/register 409 ACCOUNT_ALREADY_EXISTS requestId=41e29313-…
```

- **不會記錄**帳號、姓名、密碼、雜湊、Request Body、查詢字串或 Header。
- 客戶端斷線時記錄 `REQUEST_CANCELLED`，不回應。
- 資料庫錯誤分為 `DATABASE_UNAVAILABLE`、`DATABASE_CONSTRAINT`、`DATABASE_ERROR`、`UNEXPECTED`，只出現在日誌。

## 9. 401、403、409 的後續代碼（規劃中）

PM 已於 2027-01-02 核准代碼，但**尚未實作**：

| HTTP | `error.code` | 實作時機 |
| --- | --- | --- |
| 401 | `UNAUTHENTICATED` | 登入模組 |
| 403 | `FORBIDDEN` | 權限 Guard |
| 409 | `CONFLICT` | 第一個有需求的功能 |

`ACCOUNT_ALREADY_EXISTS` 繼續用於重複帳號，不會改成 `CONFLICT`。

實作前，框架產生的 401、403、409、415 會保留原本的狀態碼，但 `error.code` 是 `BAD_REQUEST`，訊息是「無法處理此請求」。客戶端必須先以 HTTP 狀態碼判斷。

## 10. Swagger 與正式環境封鎖

兩項功能都預設關閉，必須同時符合兩個條件才會開放：

| 功能 | 條件 1 | 條件 2 |
| --- | --- | --- |
| 會員註冊 | `NODE_ENV` 是 `development` 或 `test` | `REGISTRATION_ENABLED=true` |
| Swagger（`/docs`） | `NODE_ENV` 是 `development` 或 `test` | `SWAGGER_ENABLED=true` |

- `NODE_ENV` 是 `production`、空白、未設定或其他值時，一律關閉，任何設定都無法開啟。
- 註冊關閉時，在讀取 Body 前就回 404，不查詢資料庫也不執行雜湊。`RegistrationEnabledGuard` 是第二層保護。
- **正式環境的註冊封鎖（CR-011）必須保留到 Email Verification 完成。** 解除封鎖需要 PM 另行核准。

## 11. 已知限制與公開上線前必要事項

### 已知限制

| 限制 | 影響 |
| --- | --- |
| 沒有 Email Verification | 可以使用別人的 Email 註冊 |
| 409 會透露帳號是否存在 | 流量限制只能降低大量查詢的速度 |
| 流量限制與佇列只在單一程序 | 多台主機時，實際上限會倍增 |
| JSON 無法解析的請求不計入流量限制 | 只消耗解析資源，有 16 KB 上限。入口代理可以補強 |
| Allowlist 不檢查巢狀物件 | 目前沒有巢狀 DTO，不受影響 |
| 5 秒等候上限只在測試環境驗證過 | 正式主機須重新測試 |
| Windows 的 Argon2 尚未驗收 | 不能宣稱支援 Windows |

### 公開上線前必須完成

1. Email Verification，以及解除 CR-011 的核准。
2. 帳號刪除（DR-03）與個資告知（DR-04）。
3. HTTPS、反向代理與 `TRUST_PROXY` 設定。
4. 正式主機的雜湊效能測試，並調整並行數與等候時間。
5. 部署多個程序時，改用共用儲存的流量限制。
6. 正式資料庫的 Migration 核准。開發資料庫須另外核准，兩者不可互相替代。
7. 重新進行安全審查與 `npm audit`。
