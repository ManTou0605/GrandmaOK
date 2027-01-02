# GrandmaOK Phase A.5.S 套件安全修復：施工與驗收報告

日期：2027-01-02　｜　分支：`fix/phase-a5s-dependency-remediation`　｜　基準 main：`774642199a4846344c92d9ac19acefaa21e78222`　｜　狀態：**施工完成，等待 Reviewer 審查。不得自行合併**

## 1. 結論

- 依方案 3A 施工，完整依賴的警示由 **19 項 Moderate 降為 0**，正式依賴維持 0。6 則公告全部消除。
- 修改範圍只有 `backend/package.json` 與 `backend/package-lock.json`。程式、測試、Schema、Migration、Compose 都沒有異動。
- 驗收基準 14 項全部通過。稽核接受清單為空時判定為通過，**不需要把 `ts-jest` 加入 A-1**。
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
| 8 | 突變測試 | 54 項分類與基準相同，見第 4.1 節 |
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
| 斷言失敗 | 49（其中 1 項為 `rejects` 斷言） |
| 例外 | 4：E6/E12、CR-010 忽略客戶端斷線、CR-011、R3 |
| 逾時 | 1：CR-010 逾時後不離開佇列 |
| Survived、Invalid、Infrastructure Error | 0 |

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
