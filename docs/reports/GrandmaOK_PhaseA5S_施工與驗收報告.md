# GrandmaOK Phase A.5.S 套件安全修復：施工與驗收報告

日期：2027-01-02　｜　分支：`fix/phase-a5s-dependency-remediation`　｜　基準 main：`774642199a4846344c92d9ac19acefaa21e78222`　｜　狀態：**方案 3A 與 CR-028～CR-030 審查通過。A5S-4（glob 15.0.20）已施工，等待 Reviewer 最終驗收。不得自行合併**

## 1. 結論

- 依方案 3A 施工，完整依賴的警示由 **19 項 Moderate 降為 0**，正式依賴維持 0。6 則公告全部消除。
- 修改範圍只有 `backend/package.json` 與 `backend/package-lock.json`。程式、測試、Schema、Migration、Compose 都沒有異動。
- 驗收基準 14 項全部通過。稽核接受清單為空時判定為通過，**不需要把 `ts-jest` 加入 A-1**。
- glob 15.0.14 後來查到一則未審查的 Low 公告，已依 A5S-4 改為 15.0.20，見第 11 節。第 3、4 節保留 15.0.14 施工時的紀錄。
- 以上在雲端 Linux 手動執行。**Repository 仍沒有 CI，這不是 GitHub Actions 的結果。**

## 2. 核准依據

| 項目 | 內容 |
| --- | --- |
| 方案 | 3A：限定範圍的 `overrides`（A5S-1～A5S-3） |
| 核准 | PM 於 2027-01-02 的訊息表示方案 3A 已核准，要求正式施工 |
| 未收到的內容 | 《Phase A.5 V1.2 最終核准、A.5.S 安全補強與上架衝刺施工指令》全文沒有送達工程端。**CR-028～CR-030 與 1/15 App Store 送審計畫未收到指令，未施工**，見第 8 節 |

## 3. 修改內容

### 3.1 `package.json`

只在 `overrides` 新增五組，既有的 `@prisma/config`、`prisma` 兩組不變：

```json
"@jest/reporters": { "glob": "15.0.14" },
"jest-config": { "glob": "15.0.14" },
"jest-runtime": { "glob": "15.0.14" },
"test-exclude": { "glob": "15.0.14", "minimatch": "11.0.33" },
"@nestjs/cli": { "glob": "15.0.14" }
```

`dependencies`、`devDependencies` 與 `scripts` 沒有修改。

### 3.2 `package-lock.json`

以 `npm install --package-lock-only --ignore-scripts` 重新產生，與設計試驗的 Lockfile **逐位元組相同**。

| 異動 | 數量 | 內容 |
| --- | --- | --- |
| 更新 | 6 | `glob` 13.0.6 → 15.0.14、`path-scurry` 2.0.2 → 4.1.8、`minimatch` 10.2.6 → 11.0.33（2 處）、`brace-expansion` 5.1.5 → 5.1.6（2 處） |
| 移除 | 22 | 舊版 `glob` 10.5.0、`minimatch` 9.0.9 與不再需要的間接依賴 |
| 新增套件名稱 | 0 | — |
| 正式依賴異動 | 0 | 全部是開發用套件 |

套件總數 871 → 849。標示為已停止支援的套件 4 → 2，剩下的 `eslint` 9.39.5 與 `node-abort-controller` 與本次無關，main 上原本就有。

新版本的 integrity 與官方 Registry 相同：

| 套件 | integrity |
| --- | --- |
| glob 15.0.14 | `sha512-JkjkvDiWnQ5FkEJrS8ttopgKak3MZMshiBVQBEEiisSdiw1bcE8rGmAz/WkfLXNU9XljJwpWyqvZQIlyg5YTgw==` |
| minimatch 11.0.33 | `sha512-c3tJtUdqWVMukGJK5Zuw5Ch4dWm3iUYV6+dnHEiAoXedMbXpXBJiP21ZOiUOlYQmsgvORlVZih5gVlDqGQ0ddw==` |
| path-scurry 4.1.8 | `sha512-Mv6fY5Eyc8PaF4BzBYbAWaTzpcF8nEzFF9O6hRVuiPI7TdJg5HYVtqgkilP8HbGAHpfHzI5jtlaB8GDKFMAr3Q==` |
| brace-expansion 5.1.6 | `sha512-5lEFQ+l0ycwynRkc7f9Cny32Pe2tmBvE2G7qtlXR+bFo270j9N0v5pUDuJQDzbzFPwVjEEijs70FMeAnv4bsSw==` |

### 3.3 施工後的依賴樹

```text
@nestjs/cli 11.0.24 ─ glob 15.0.14 ─ minimatch 11.0.33
jest 30.5.2 ─ @jest/reporters、jest-config、jest-runtime ─ glob 15.0.14（同一份）
ts-jest 29.4.15 ─ @jest/transform ─ babel-plugin-istanbul 8.0.0 ─ test-exclude 7.0.2
                                                               ├─ glob 15.0.14（同一份）
                                                               └─ minimatch 11.0.33
```

`jest`、`ts-jest`、`@nestjs/cli`、NestJS 與 Prisma 的版本都沒有改變。

## 4. 驗收結果

環境：雲端 Linux x64、Node.js 22.24.0、npm 10.9.9、PostgreSQL 17.12（`cluster_name=grandmaok-test`），`NODE_ENV=test`、`LC_ALL=C.UTF-8`，獨立測試資料庫，每次隨機密碼，結束後移除。

| # | 項目 | 結果 |
| --- | --- | --- |
| 1 | 施工前重新稽核 | 19 項、6 則公告，與設計時相同，沒有新公告 |
| 2 | `npm ci` | 成功，執行後 Lockfile 沒有改變 |
| 3 | Prisma Validate、Generate | 成功 |
| 4 | TypeScript、ESLint、Build | 成功，ESLint 警告 0 |
| 5 | Unit Test | **426／426**，失敗 0、略過 0 |
| 6 | Migration 生命週期 | **13／13**，在空白資料庫執行 |
| 7 | E2E Test | **341／341**，失敗 0、略過 0 |
| 8 | 突變測試 | 54 項分類與基準相同，見第 4.1 節與第 10.3 節 |
| 9 | 測試名稱與內容 | `backend/src`、`backend/test`、`backend/prisma`、Compose 與 main 沒有差異 |
| 10 | 完整稽核、正式稽核 | **0、0**。結束代碼都是 0 |
| 11 | 套件差異及依賴樹 | 只有第 3.2 節的 28 處，正式依賴 0 處；`npm ls` 沒有錯誤 |
| 12 | `glob` 相關功能 | 覆蓋率報告、多專案與覆蓋率門檻、NestJS CLI 資產複製，輸出都與 main 相同 |
| 13 | 稽核判定 | 接受清單為空時 PASS，阻擋 0、無法評估 0 |
| 14 | Rollback | 通過，見第 6 節 |

另外執行 102 項資料庫約束行為測試，全部通過，前後資料筆數相同。

### 4.1 突變測試與 CR-010

| 結果 | 項數 |
| --- | --- |
| 自動分類（原始） | ASSERTION 48、ERROR_ONLY 5、TIMEOUT 1 |
| 設計文件的分類 | 斷言失敗 49、例外 4、逾時 1 |
| Survived、Invalid、Infrastructure Error | 0 |

兩種分類的差異只有 1 項，對照見第 10.3 節。

分類與 main 的基準逐項相同。每項突變結束後都已還原，副本與原始碼沒有差異。

逾時那 1 項不算有效偵測，另外執行專項驗證：

| 驗證 | 原版 | 突變後 |
| --- | --- | --- |
| A. 單一測試 | 通過 | 失敗：預期 `[2, 0]`，實際 `[2, 1]` |
| B. 獨立程序探針 | 啟動 1 次，結束後等候 0 | 啟動 5,002 次，結束後等候 1 |

### 4.2 稽核參數與有效設定（CR-024）

- 參數：`--registry=https://registry.npmjs.org/ --include=dev --include=optional --include=peer --audit-level=info`。
- 有效設定：`omit` 為空，`include` 為 `dev`、`optional`、`peer`，`audit-level` 為 `info`，Registry 為官方位址。
- 漏洞樣本：以相同參數稽核只含 `glob` 13.0.6 的測試用 Lockfile，找到原本的 6 則公告，證明 0 項不是因為沒有檢查。
- 完整稽核的 `dev` 依賴數 574，與 Lockfile 相符。

### 4.3 E2E 警告

`MaxListenersExceededWarning` 仍為 6 行，與修改前相同，來源是測試程式。由 CR-027 在 A.5.1 之後處理。

## 5. 剩餘風險

| 風險 | 等級 | 控制 |
| --- | --- | --- |
| 不是 Jest、test-exclude、NestJS CLI 宣告支援的組合 | 中 | 完整回歸通過；Jest 主分支已改用 glob 15 |
| glob 15、minimatch 11 更新頻繁，日後可能有新公告 | 中 | 每月檢查；稽核保持阻擋 |
| glob 15.0.14 受未審查公告 GHSA-c239-qjhw-c3qg 影響（Low） | 低 | 目前用法不符合已知觸發條件；改用 15.0.20 等待 PM 決定（A5S-4），見第 10.1 節 |
| `npm audit` 不包含未審查的公告 | 中 | 每月人工查詢，見第 10.4 節 |
| `overrides` 由 2 組增加為 7 組 | 低 | 移除條件見 [PR #27](https://github.com/ManTou0605/GrandmaOK/pull/27) 的修復方案第 3.5 節 |
| Prisma 內嵌 `effect` 3.20.0 | 低 | **仍未修復**（T-04），npm 稽核看不到它 |
| `npm audit signatures` 未完成 | 低至中 | T-02。已比對 integrity |
| Windows 未驗收 | 中 | T-01 |

等級是工程端的評估。

## 6. Rollback

在拋棄式副本還原 main 的兩個檔案後：

- `npm ci`、Prisma Generate、Build 成功，Unit 426／426。
- 警示回到 19 項，`glob` 13.0.6、10.5.0 與 `minimatch` 10.2.6、9.0.9 都恢復。
- 安裝結果與 main 的 Lockfile 相同。不同的 29 項全部是其他平台的選用套件，Linux 本來就不會安裝。

正式復原方式：Revert 本 PR，再執行 `npm ci` 與完整測試。不涉及資料庫、API 或正式環境。復原後 A.5.1 的稽核會因 `ts-jest` 未核准而阻擋。

## 7. 合併後的狀態

| 項目 | 狀態 |
| --- | --- |
| T-06（19 項 Moderate） | 修復。合併並經 Reviewer 確認後，A-1 才可依 A5S-3 以「已修復」結案 |
| T-21（`ts-jest` 來源） | 不再需要，稽核接受清單預計為空白 |
| A.5.1 | 本 PR 合併後才能開始 |
| CR-027 | A.5.1 合併後 |
| T-04、T-05（Prisma `effect`） | 未修復，維持追蹤 |

管理文件（PM 決策紀錄、CR 追蹤表、施工進度表、風險清單）的 A.5.S 設計階段更新在 [PR #27](https://github.com/ManTou0605/GrandmaOK/pull/27)。本 PR 不重複修改，避免兩個 PR 衝突。

### 開發進度

| 順序 | 階段 | 狀態 |
| --- | --- | --- |
| 1 | A.5.S 設計（PR #27） | 等待審查 |
| 2 | **A.5.S 施工（本 PR）** | **施工完成，等待審查** |
| 3 | A.5.1 基本 CI | 未施工，等待本 PR 合併 |
| 4 | CR-027 | 未施工，等待 A.5.1 |
| 5 | A.5.2～A.5.4 | 未施工 |
| 6 | B.1 登入與權限設計 | 未開始，A.5 結案後 |

## 8. 未收到指令，未施工

| 項目 | 狀態 |
| --- | --- |
| CR-028 | **未收到指令，未施工** |
| CR-029 | **未收到指令，未施工** |
| CR-030 | **未收到指令，未施工** |
| 1/15 App Store 送審計畫 | **未收到指令，未規劃。** 目前沒有 App 專案，後端只完成註冊，登入尚未施工 |

工程端沒有推測上述內容。請提供《Phase A.5 V1.2 最終核准、A.5.S 安全補強與上架衝刺施工指令》全文後再安排。

## 9. 施工限制遵守情況

沒有執行 `npm audit fix`；沒有更新、移除或替換套件，只新增核准的 `overrides`；沒有把 `ts-jest` 加入接受清單；沒有建立 Workflow；沒有修改業務程式、測試、Prisma Schema 或 Migration；沒有對開發或正式資料庫執行 Migration；沒有升級 Node.js；沒有施工 CR-027；沒有部署，也沒有合併。

## 10. 最終補強（CR-028～CR-030）

依 2027-01-02 Reviewer 審查決議補充。**沒有重複施工 3A，也沒有修改套件。** 證據多數取自原有的施工日誌；只有 main 的測試名稱沒有舊紀錄，因此在拋棄式副本重新執行一次 main 的 Unit、生命週期與 E2E 取得名單。

### 10.1 CR-028 新公告與最低安全版本

這兩則公告是維護者自行發布、**尚未經 GitHub 審查**的公告，npm 稽核資料庫目前沒有收錄，所以 `npm audit` 看不到。內容取自 [Fencer Intel](https://intel.fencer.dev/GHSA-j45f-28x4-x885) 的公開副本，GitHub 公告頁面在這個環境無法讀取，合併前請 Reviewer 再核對一次。

| 公告 | 套件與受影響版本 | 等級 | 問題 | 修復版本 | 發布 |
| --- | --- | --- | --- | --- | --- |
| [GHSA-j45f-28x4-x885](https://intel.fencer.dev/GHSA-j45f-28x4-x885) | minimatch `>=11.0.0 <=11.0.30` | Low，CVSS 3.7 | 約 64 KiB 的樣式使編譯時間呈平方成長，卡住事件迴圈 | 11.0.31 | 2026-12-29 |
| [GHSA-58cg-cf7x-xrp8](https://intel.fencer.dev/GHSA-58cg-cf7x-xrp8) | minimatch `>=11.0.0 <=11.0.31` | Moderate，CVSS 5.9 | 含萬用字元且 `[` 未關閉的樣式仍為平方成長 | 11.0.33 | 2026-12-31 |

**minimatch 最低安全版本由 11.0.25 更新為 11.0.33。** 11.0.32 沒有發布。

| 套件 | 核准版本 | 結果 |
| --- | --- | --- |
| minimatch | 11.0.33 | **不受任何已知公告影響**。Lockfile 內 3 處 minimatch 11 都是 11.0.33 |
| glob | 15.0.14 | **受一則新的未審查公告影響**，見下表 |
| path-scurry 4.1.8、brace-expansion 5.1.6 | — | 未找到公告 |

重新確認時另外發現：

| 公告 | 受影響版本 | 等級 | 問題 | 修復版本 |
| --- | --- | --- | --- | --- |
| [GHSA-c239-qjhw-c3qg](https://intel.fencer.dev/GHSA-c239-qjhw-c3qg) | glob `>=10.4.0 <=15.0.19` | Low，CVSS 2.5，需本機存取 | `includeChildMatches` 的修補不完整，搭配 Windows 跳脫選項時，含反斜線的目錄可能繞過過濾 | 15.0.20（2026-12-29） |

影響評估：Jest 的 `@jest/reporters`、`jest-config`、`jest-runtime` 呼叫 glob 時設定 `windowsPathsNoEscape: true`，但都沒有使用 `includeChildMatches`；test-exclude 與 NestJS CLI 兩者都沒有使用。工程端判斷目前的用法不符合觸發條件，但公告沒有公開完整條件，**無法確認**。

因此 glob 的最低安全版本為 **15.0.20**。依「不得新增非必要套件異動」，**本次沒有修改**，改列為 PM 決策 A5S-4。已在拋棄式副本試驗：把五組 `overrides` 的 15.0.14 改為 15.0.20，Lockfile 只變動 `glob` 1 處，Build 成功、Unit 426／426、稽核 0。

**稽核工具的限制：** `npm audit` 不包含未審查的公告。這次 3 則都屬於這種情況，因此每月追蹤必須另外人工查詢，見第 10.4 節。

### 10.2 CR-029 前後比較證據

| 項目 | 修改前（main） | 修改後 | 結果 |
| --- | --- | --- | --- |
| Unit 測試名稱與狀態 | 426 | 426 | **逐項相同**，`diff` 無輸出 |
| E2E 測試名稱與狀態 | 341 | 341 | **逐項相同** |
| 生命週期 | 13 | 13 | 相同 |
| 覆蓋率 `coverage-final.json` | 41 個檔案 | 41 個檔案 | 每個檔案的語句、函式、分支計數**完全相同**，總行覆蓋率 79.84% |
| Jest 多專案搜尋與覆蓋率門檻 | 2 個專案、3 項測試，門檻不足回報失敗 | 相同 | 排除路徑後的輸出相同 |
| NestJS CLI 資產複製 | `**/*.hbs` 與 `a/*.json` 各複製 1 個，未列入的檔案沒有複製 | 相同 | 檔案清單相同 |

- 名單以檔案路徑加完整測試名稱排序比對，原始清單與 `diff` 結果在交付包內。
- 多專案測試刻意放入一個不應被搜尋到的目錄，確認 glob 只找到 `pkg-*`，並設定單一檔案的覆蓋率門檻，確認使用 glob 的門檻判斷仍然生效。
- 資產測試刻意放入不符合規則的檔案，確認沒有被複製。

#### Windows（尚未驗證）

工程端沒有 Windows 環境，**以下都沒有執行**。glob 15 與 Jest 在 Windows 使用 `windowsPathsNoEscape`，路徑處理與 Linux 不同，因此這項驗證與本次修改直接相關。

請在 Windows x64、Node.js 22.24.0 的 PowerShell 執行：

```powershell
git fetch origin
git checkout fix/phase-a5s-dependency-remediation
cd backend
node -v                      # 必須是 v22.24.0
npm ci
$env:NODE_ENV = 'test'
$env:DATABASE_URL = 'postgresql://x:x@127.0.0.1:1/x'
npx prisma validate
npx prisma generate
npx tsc --noEmit
npm run lint
npm run build
npx jest                     # 預期 426 passed
npx jest --coverage          # 預期 All files 行覆蓋率 79.84
npm ls glob minimatch        # 預期只有 glob 15.0.14、minimatch 11.0.33 與 3.1.5
npm audit --registry=https://registry.npmjs.org/ --include=dev --include=optional --include=peer --audit-level=info
# 預期 found 0 vulnerabilities
```

有 Docker Desktop 時，另外依《開發環境及維護文件》建立 `backend/.env.test`，再執行 `npm run test:db:up`、`npm run test:db:lifecycle`（13）、`npm run test:e2e`（341）、`npm run test:db:down`。完成後請保留完整輸出。任何一項不同都不得宣稱支援 Windows（T-01）。

### 10.3 CR-030 統一報告格式

#### 突變分類

**正式紀錄以自動分類為準：ASSERTION 48、ERROR_ONLY 5、TIMEOUT 1。** 設計文件另以人工判讀列為 49、4、1，兩者只差 1 項：

| 突變 | 自動分類 | 設計文件 | 轉換理由 |
| --- | --- | --- | --- |
| CR-010 雜湊後不檢查斷線 | ERROR_ONLY | 斷言失敗 | 失敗來自登記的測試中的 `expect(...).rejects.toBeInstanceOf(RequestCancelledError)`。Jest 的 JSON 對 `rejects` 斷言沒有提供比對結果欄位，腳本因此無法辨認為斷言 |
| E6/E12、CR-010 忽略客戶端斷線、CR-011、R3 | ERROR_ONLY | 例外 | 相同，不轉換 |
| CR-010 逾時後不離開佇列 | TIMEOUT | 逾時 | 相同。專項驗證 A、B 通過前不算有效偵測 |
| 其他 48 項 | ASSERTION | 斷言失敗 | 相同 |

修改前後兩次的自動分類逐項相同。A.5.4 施工時，腳本應直接辨認 `rejects` 斷言，使自動分類與設計文件一致，不再需要人工轉換。

#### 安全稽核

| 稽核 | 實際指令（在 `backend/` 執行） | 有效設定 | 結束代碼：修改前 → 後 | 結果：修改前 → 後 |
| --- | --- | --- | --- | --- |
| 完整依賴 | `npm audit --json --registry=https://registry.npmjs.org/ --include=dev --include=optional --include=peer --audit-level=info` | `omit` 空、`include` 為 dev、optional、peer，`audit-level` info | 1 → **0** | 19 → **0** |
| 正式依賴 | `npm audit --json --registry=https://registry.npmjs.org/ --omit=dev --audit-level=info` | `omit` 為 dev，`include` 空，`audit-level` info | 0 → **0** | 0 → 0 |

- **正式依賴稽核確實使用 `--omit=dev`。**
- 兩者的 Registry 都是 `https://registry.npmjs.org/`。有效設定以相同參數執行 `npm config list --json` 取得，原始輸出在交付包內。
- 完整依賴的 dev 依賴數為 574，與 Lockfile 一致；漏洞樣本仍能被找到，證明 0 不是因為略過開發依賴。

### 10.4 `overrides` 移除條件與每月追蹤

| `overrides` | 移除條件 |
| --- | --- |
| `@prisma/config` → effect、`prisma` → mysql2（既有） | Prisma 7.x 官方版修復內嵌依賴（T-04、T-05） |
| `@jest/reporters`、`jest-config`、`jest-runtime` → glob | Jest 正式版使用已修復的 glob，且不受未審查公告影響 |
| `test-exclude` → glob、minimatch | test-exclude 或 babel-plugin-istanbul 發布修復版，並由 Jest 採用 |
| `@nestjs/cli` → glob | NestJS CLI 發布使用已修復套件、與 NestJS 11 相容的版本 |

移除任何一組都必須另開 PR，並重新執行完整驗收。

**每月追蹤**：每月 2 日，由後端負責人執行，下次為 2027-02-02（與 A-1 重新評估同一天）。

1. 執行第 10.3 節兩項稽核，記錄結束代碼與結果。
2. `npm view` 查詢 `jest`、`@jest/reporters`、`jest-config`、`jest-runtime`、`test-exclude`、`babel-plugin-istanbul`、`@nestjs/cli`、`prisma`、`@prisma/config` 的最新版本與依賴，判斷是否符合移除條件。
3. **人工查詢** glob、minimatch、effect 在 GitHub 的公告，包含未審查的公告。npm 稽核不包含這些。
4. 受影響時另開修復 PR，不得以擴大接受清單處理。
5. 結果寫入《已知限制及風險清單》第 3 節。

**Prisma 內嵌的 effect 3.20.0 仍未修復**，每月追蹤繼續列入，任何文件都不得宣稱已修復。

### 10.5 PR 關係與合併順序

| PR | 分支 | 內容 | 依賴 |
| --- | --- | --- | --- |
| [#27](https://github.com/ManTou0605/GrandmaOK/pull/27) | `docs/phase-a5s-dependency-remediation` | 盤點、修復方案、CI 設計 V1.2、管理文件、V1.0 上架評估 | 無 |
| [#28](https://github.com/ManTou0605/GrandmaOK/pull/28) | `fix/phase-a5s-dependency-remediation` | 套件修復、施工與驗收報告 | 報告引用 #27 的文件 |

- 兩個 PR 沒有修改相同的檔案，任一順序合併都不會衝突。
- **建議先合併 #27，再合併 #28**，讓文件先有修復方案與核准紀錄，套件異動後進入。
- 兩者都須取得 Reviewer 最終核准，工程端不會自行合併。
- **更新：** PR #27 已於 2027-01-02 23:40（台北時間）經核准合併，main 為 `1711d05942689b167ff42654eaea10ba0d6b47f3`。PR #28 已合併最新 main，沒有衝突。

## 11. A5S-4：glob 15.0.20 正式更新與驗收

依 2027-01-02 PM 核准 A5S-4。沿用本分支與 PR #28，沒有建立新分支。

### 11.1 施工前公告確認

| 來源 | 結果 |
| --- | --- |
| npm 官方公告資料庫（glob 15.0.20、minimatch 11.0.33、path-scurry 4.1.8、brace-expansion 5.1.6、@isaacs/nonrecursive-glob-match 1.1.15） | 沒有任何公告 |
| 未審查公告（[Greywatch](https://www.greywatch.ai/early-warnings/packages/npm/glob/)、[Fencer Intel](https://intel.fencer.dev/GHSA-wrmj-w8jm-xw4g)） | **glob 15.0.20 受 GHSA-wrmj-w8jm-xw4g 影響** |

| 公告 | 受影響版本 | 等級 | 觸發條件 | 修復版本 | 發布 |
| --- | --- | --- | --- | --- | --- |
| GHSA-wrmj-w8jm-xw4g | glob `>=10.4.0 <=15.0.20` | Low，CVSS 2.5，需本機存取 | 使用 `includeChildMatches: false` 並比對 `cwd` 時，產生錯誤的忽略規則 | 15.0.21 | 2027-01-01 |

處理方式：

- 依指令「不得自行變更為其他未核准版本」，**維持核准的 15.0.20，沒有改成 15.0.21**。
- 這則公告的受影響範圍也包含原本的 15.0.14，因此改為 15.0.20 不會增加風險，並修復 GHSA-c239-qjhw-c3qg。
- Jest、test-exclude 與 NestJS CLI 都沒有使用 `includeChildMatches`，工程端判斷目前用法不符合觸發條件。公告沒有公開完整內容，無法完全確認。
- 是否改為 15.0.21 列為 **A5S-5**，請 PM 決定。15.0.21 發布於 2027-01-01，目前是最新版。

### 11.2 異動內容

| 檔案 | 異動 |
| --- | --- |
| `backend/package.json` | 五組 `overrides` 的 glob 由 15.0.14 改為 15.0.20，其他不變 |
| `backend/package-lock.json` | **只有 `node_modules/glob` 一個項目**：版本、來源、integrity 與依賴宣告（`minimatch ^11.0.31`、`path-scurry ^4.1.8`） |

- 沒有其他套件版本變動。minimatch 11.0.33、path-scurry 4.1.8、brace-expansion 5.1.6 維持不變。
- Prisma、effect、mysql2 的 `overrides` 保留。
- integrity `sha512-zbhDoU5polLwHCs+HMtGxj9JmcOtIu/hZu1nJ2l5HPpG/63m5/RN+hxbbrkQ482YYTgcOLiU0XL8tTuHACVrzQ==`，與官方 Registry 相同。
- 與先前的拋棄式試驗 Lockfile 逐位元組相同。

### 11.3 驗收結果（glob 15.0.20）

以下全部在更新後重新執行，**沒有沿用 15.0.14 的結果**。環境同第 4 節。

| 項目 | 通過條件 | 結果 |
| --- | --- | --- |
| `npm ci` | 成功，Lockfile 不被改寫 | 通過 |
| `npm ls` | 無依賴衝突 | 通過，結束代碼 0 |
| Prisma Validate、Generate | 通過 | 通過 |
| TypeScript、ESLint、Build | 通過 | 通過，ESLint 警告 0 |
| Unit Test | 426／426 | **426／426**，略過 0 |
| Migration 生命週期 | 13／13 | **13／13**，空白資料庫 |
| E2E Test | 341／341 | **341／341**，略過 0 |
| 資料庫約束行為 | 102／102 | **102／102** |
| 完整依賴稽核 | 0 | **0**，結束代碼 0 |
| 正式依賴稽核（`--omit=dev`） | 0 | **0**，結束代碼 0 |
| 稽核有效設定、漏洞樣本 | 符合 | 符合；樣本仍找到漏洞 |
| 稽核判定（空白接受清單） | PASS | PASS |
| 測試名稱 | 與基準一致 | Unit 426、E2E 341 與 main 逐項相同 |
| 覆蓋率 | 不得退化 | 41 個檔案**完全相同**，行覆蓋率 79.84% |
| Jest 多專案搜尋與門檻 | 正常 | 與 main 輸出相同 |
| NestJS CLI 資產複製 | 正常 | 與 main 相同 |
| Rollback | 通過 | 見第 11.5 節 |

main 沒有新增測試，基準仍為 882 項（426＋341＋13＋102）。

### 11.4 深度驗證（glob 15.0.20）

| 項目 | 結果 |
| --- | --- |
| 突變測試 54 項 | 自動分類 ASSERTION 48、ERROR_ONLY 5、TIMEOUT 1，與 main 基準及 15.0.14 逐項相同；Survived、Invalid、Infrastructure Error 0 |
| CR-010 專項驗證 | A：原版通過，突變後失敗（`[2, 0]` → `[2, 1]`）。B：原版啟動 1 次，突變後 5,002 次 |
| ER、Migration、Prisma、測試資料庫比對 | 總差異 0 |
| ER／Migration 負向驗證 | **14／14 全部偵測** |

逾時的那 1 項以專項驗證 A、B 確認，沒有把逾時當作唯一證據。每項突變都已還原，副本與原始碼沒有差異。E2E 警告仍為 6 行，與修改前相同。

### 11.5 Rollback

在拋棄式副本實際執行：

| 還原目標 | 結果 |
| --- | --- |
| 只撤回 A5S-4（回到 glob 15.0.14，`814d949`） | `npm ci`、Build 成功，Unit 426，稽核 0 |
| 撤回整個 PR #28（回到 main） | `npm ci`、Build 成功，Unit 426，稽核回到 19，glob 13.0.6 |

兩種情況下，安裝結果都與 Lockfile 一致（其他平台的選用套件除外）。

### 11.6 合併後的處理

合併並經 Reviewer 驗收後：

| 項目 | 處理 |
| --- | --- |
| T-06、A-1 | 依修復驗收結果結案 |
| CI 稽核接受清單 | 空白 |
| T-21 | 依最終依賴分析結案：修復後 `ts-jest` 已不會到達任何有漏洞的版本 |
| T-04、T-05（Prisma 內嵌 effect 3.20.0） | **未修復，繼續列管** |
| T-01、T-02 | 未驗證，不結案 |
| 合併後的 main SHA | 合併時記錄 |

### 11.7 未完成與限制

- Windows 未驗證（T-01），不得宣稱已完成 Windows 驗收。
- `npm audit signatures` 未完成（T-02）。
- 以上都在雲端 Linux 手動執行，不是 GitHub Actions 的結果。
