# GrandmaOK Phase A.5.S 套件修復方案及測試計畫

日期：2027-01-02　｜　對應 main：`774642199a4846344c92d9ac19acefaa21e78222`　｜　狀態：**等待 Reviewer 審查及 PM 核准。核准前不修改套件**

漏洞與依賴現況見[套件安全盤點報告](GrandmaOK_PhaseA5S_套件安全盤點報告.md)。

## 1. 結論

**方案一與方案二都無法完全修復。** Jest 30 與 NestJS CLI 目前沒有已修復的官方版本，這是本次的主要阻礙。

建議採用**方案 3A：以限定範圍的 `overrides`，只把 Jest 與 NestJS CLI 使用的 `glob`、`minimatch` 換成已修復版本**。試驗結果為 6 則公告全部消除、警示 19 → 0，既有測試全部通過，也不需要把 `ts-jest` 加入 A-1。

需要 PM 特別注意：3A 會**新增 `overrides`**，且 `glob` 與 `minimatch` 都跨 Major 版本，**不是 Jest、test-exclude 與 NestJS CLI 目前宣告支援的組合**。Jest 主分支已改用 `glob ^15.0.9`，方向相同，但尚未發布。

## 2. 方案比較

所有方案都在拋棄式副本試驗，沒有修改 Repository 的套件檔案，也沒有執行 `npm audit fix`。

| 方案 | 套件與版本 | 跨 Major | 稽核結果 | 剩餘公告 |
| --- | --- | --- | --- | --- |
| 現況 | — | — | 19 | 6 則 |
| **1A** 升級 NestJS CLI | `@nestjs/cli` 12.1.0 | 是 | 19 | 原有 6 則，另新增 5 則 |
| **1B** 改用 Jest 30.2.0 | `jest` 30.2.0（降版） | 否 | 3～7 | 6 則 |
| **2** 在原範圍內更新 | `glob` 13.0.7 等 | 否 | 19 | 至少 5 則 |
| **3A** 限定範圍 `overrides`（**建議**） | `glob` 15.0.14、`minimatch` 11.0.33 | 間接依賴是 | **0** | 0 |
| **3B** 3A 加 CLI 12 | 3A，加 `@nestjs/cli` 12.1.0 與 `minimatch` override | 是 | 0，須重新產生整份 Lockfile | 0 |
| **3C** 3A 加移除 CLI | 3A，移除 `@nestjs/cli`，改用 `tsc` 建置 | 間接依賴是 | 0 | 0 |
| **3D** 只用官方版本 | `jest` 29.7.0、`@types/jest` 29.5.14，移除 `@nestjs/cli` | 是（降版） | 0 | 0，但使用已停止支援的 glob 7.2.3 |

說明：

- 方案 2：`npm update` 在原範圍內沒有改變任何版本，因為 `@nestjs/cli` 固定使用 13.0.6。即使 Jest 改用 13.0.7，也只消除 GHSA-3g3m-2fjr-6pw4。
- 1B 的警示數雖然下降，glob 10.5.0 仍安裝在 Jest 內。範圍為沿用 Lockfile（7）與重新產生（3）兩種結果。
- 3B 沿用現有 Lockfile 時仍有 17 項，必須重新產生整份 Lockfile 才會歸零，連帶更新許多無關的套件。
- 3D 的 glob 7.2.3 被作者標示為不再支援，且含有已公開的安全問題。**npm 稽核為 0 不代表安全。**

### 影響與成本

| 方案 | 異動檔案 | Jest、ts-jest | NestJS | TypeScript 與測試架構 | 施工與測試成本 | Rollback |
| --- | --- | --- | --- | --- | --- | --- |
| 1A | 兩個套件檔 | 無 | CLI 與核心 Major 不同 | 試驗通過 | 中 | 容易 |
| 1B | 兩個套件檔 | Jest 降版 | 無 | 未測試 | 中 | 容易 |
| 2 | 無有效異動 | 無 | 無 | 無 | — | — |
| **3A** | 兩個套件檔 | 版本不變，只替換間接依賴 | 版本不變 | **不變，試驗通過** | **低** | **容易** |
| 3B | 兩個套件檔，範圍大 | 同 3A | CLI 與核心 Major 不同 | 編譯與 Unit Test 通過 | 中至高 | 容易 |
| 3C | 兩個套件檔及建置指令 | 同 3A | 失去 `nest start --watch` 等指令 | 建置成果相同，開發流程改變 | 中 | 中 |
| 3D | 兩個套件檔及建置指令 | Major 降版 | 同 3C | 屬於測試架構的重大變更 | 高 | 中 |

- 「兩個套件檔」指 `backend/package.json` 與 `backend/package-lock.json`。
- 所有方案都不修改 Prisma 套件與既有的 `effect`、`mysql2` `overrides`。Prisma 內嵌的 `effect` 在每一個方案都**仍未修復**。
- 更換測試框架未經核准，不列入評估。

## 3. 建議方案 3A

### 3.1 異動內容

`backend/package.json` 只在 `overrides` 新增五組，既有兩組不變：

```json
"@jest/reporters": { "glob": "15.0.14" },
"jest-config": { "glob": "15.0.14" },
"jest-runtime": { "glob": "15.0.14" },
"test-exclude": { "glob": "15.0.14", "minimatch": "11.0.33" },
"@nestjs/cli": { "glob": "15.0.14" }
```

`package-lock.json` 共 28 處：

| 異動 | 內容 |
| --- | --- |
| 更新 6 處 | `glob` 13.0.6 → 15.0.14、`path-scurry` 2.0.2 → 4.1.8、`minimatch` 10.2.6 → 11.0.33（兩處）、`brace-expansion` 5.1.5 → 5.1.6（兩處） |
| 移除 22 處 | 舊版 `glob` 10.5.0、`minimatch` 9.0.9 與不再需要的間接依賴 |
| 新增套件名稱 | **0** |

全部是開發用套件，正式依賴沒有異動，套件總數由 871 降為 849。

### 3.2 選擇理由

- **限定範圍：** 只影響列出的五個套件。日後其他套件帶入有漏洞的 `glob` 時，稽核仍會發現，不會被全域設定掩蓋。
- **glob 15.0.14：** 避開全部 4 則公告的最低版本。15.0.21 也通過試驗，但發布只有一天。glob 15 近期幾乎每日更新，選擇發布較久的版本可降低風險。
- **minimatch 11.0.33：** 專案的 typescript-eslint 已使用同一版本，不會再增加一個新版本。
- **固定完整版本：** 不使用 `^` 範圍，避免重新產生 Lockfile 時自動改變。

### 3.3 試驗結果

| 項目 | 結果 |
| --- | --- |
| `npm ci`、`npm ls` | 通過，沒有衝突或 Node.js 版本警告 |
| Prisma Validate、Generate | 通過 |
| TypeScript、ESLint、Build | 通過 |
| Unit Test | 426／426 |
| Migration 生命週期 | 13／13 |
| E2E Test | 341／341 |
| 突變測試 | 54 項分類與修改前相同：測試失敗 53 項，其中 4 項是例外；逾時 1 項 |
| 覆蓋率報告 | 與修改前逐行相同（行覆蓋率 79.84%） |
| Jest 多專案路徑、覆蓋率門檻、NestJS CLI 資產複製 | 與修改前輸出相同。這些是實際使用 `glob` 的功能 |
| 完整稽核、正式稽核 | 0、0 |
| 稽核判定原型，接受清單為空 | PASS。**不需要 `ts-jest`** |
| 還原後 `npm ci` | 安裝結果與 main 完全相同，426 項通過，警示回到 19 |

E2E 仍有 6 行 `MaxListenersExceededWarning`，與修改前相同，由 CR-027 處理。

以上是雲端 Linux 的手動試驗，**不是 CI 結果，也不能取代正式施工驗收**。CR-010 那 1 項逾時本身不算有效偵測，已另外執行專項驗證 A、B：原版都通過，突變後都失敗。

### 3.4 剩餘風險

| 風險 | 等級 | 控制 |
| --- | --- | --- |
| 不是官方宣告支援的組合 | 中 | 完整回歸、限定範圍；Jest 主分支已採用相同 Major |
| `glob` 15 更新頻繁，日後可能有新公告 | 中 | 每月檢查；稽核保持阻擋，不自動接受 |
| `overrides` 由 2 組增加為 7 組 | 低 | 第 3.5 節的移除條件 |
| `npm audit signatures` 未完成 | 低至中 | T-02。施工時比對 Lockfile 的 integrity 與官方 Registry |
| Windows 未驗收 | 中 | T-01 |

等級是工程端的評估。

### 3.5 移除條件

| `overrides` | 何時移除 |
| --- | --- |
| `@jest/reporters`、`jest-config`、`jest-runtime` | Jest 正式版使用已修復的 glob |
| `test-exclude` | test-exclude 或 babel-plugin-istanbul 發布修復版，並由 Jest 採用 |
| `@nestjs/cli` | CLI 發布使用已修復套件的相容版本 |

每月檢查一次，移除時須重新執行完整驗收。

## 4. 施工後的測試計畫

核准後才建立獨立分支 `fix/phase-a5s-dependency-remediation`，只修改兩個套件檔與相關文件。環境沿用 `NODE_ENV=test`、`LC_ALL=C.UTF-8` 及獨立測試資料庫。

| # | 項目 | 通過條件 |
| --- | --- | --- |
| 1 | 施工前重新稽核 | 公告與本報告一致。有新公告就停止並回報 |
| 2 | `npm ci` | 成功，且執行後 Lockfile 沒有改變 |
| 3 | Prisma Validate、Generate | 成功 |
| 4 | TypeScript、ESLint、Build | 成功，警告 0 |
| 5 | Unit Test | 426／426，略過 0 |
| 6 | Migration 生命週期 | 13／13 |
| 7 | E2E Test | 341／341，略過 0 |
| 8 | 突變測試 | 54 項，斷言失敗、例外、逾時分開統計，分類與基準相同。CR-010 專項驗證 A、B 通過 |
| 9 | 測試名稱與內容 | `backend/test`、`*.spec.ts` 與 main 沒有差異，不刪除、略過或弱化 |
| 10 | 完整稽核、正式稽核 | 都是 0。實際參數、有效設定與漏洞樣本依 CR-024 補充要求確認 |
| 11 | 套件差異及依賴樹 | 只有第 3.1 節的 28 處異動，正式依賴 0 處 |
| 12 | `glob` 相關功能 | 覆蓋率、多專案路徑、CLI 資產複製與基準相同 |
| 13 | 稽核判定 | 接受清單為空時 PASS |
| 14 | Rollback | 在副本還原兩個檔案，安裝結果與原 main 相同，測試通過 |

任何一項不符就停止施工並回報，不以放寬標準處理。

## 5. Rollback

1. Revert 該 PR，還原 `package.json` 與 `package-lock.json`。
2. 執行 `npm ci`、`prisma generate`、`build` 與完整測試。
3. 確認安裝的版本與原 main 相同。

不涉及資料庫、API 或正式環境。**復原後 19 項警示會回來，A.5.1 的稽核也會因 `ts-jest` 未核准而阻擋**，必須由 PM 重新決定。

## 6. 需要 PM 核准

| 編號 | 問題 | 建議 |
| --- | --- | --- |
| A5S-1 | 是否核准 3A，新增第 3.1 節的五組 `overrides`？ | **同意** |
| A5S-2 | 是否核准 `glob` 15.0.14、`minimatch` 11.0.33，以及連帶的 `path-scurry` 4.1.8、`brace-expansion` 5.1.6？ | **同意**。施工前若有新公告，停止並重新申請 |
| A5S-3 | 修復驗收後，A-1 是否以「已修復」結案，稽核接受清單改為空白？ | **同意**。修復合併前，A-1 範圍與 2027-02-02 期限不變 |
| A5S-4（新增） | 是否把五組 `overrides` 的 glob 由 15.0.14 改為 15.0.20？15.0.14 受未審查的 Low 公告 GHSA-c239-qjhw-c3qg 影響 | **同意，以 PR #28 的一個追加 Commit 施工**。試驗只變動 1 處 Lockfile，Unit 426 通過、稽核 0 |

A5S-1～A5S-3 已於 2027-01-02 核准，PR #28 已施工。A5S-4 已核准並施工（glob 15.0.20）。

### 不核准時的替代方案

| 選擇 | 影響 |
| --- | --- |
| 等待 Jest、test-exclude 與 NestJS CLI 發布修復版 | 時間無法預估。**A.5.1 會持續停止**，因為不接受 `ts-jest` 時稽核無法通過 |
| 採用 3C | 不再依賴 NestJS CLI，但要改變開發指令，仍需要 Jest 的 `overrides` |
| 採用 3D | 不使用新的 `overrides`，但測試框架降版並使用停止支援的 glob 7 |

工程端不建議為了開始 A.5.1 而擴大 A-1。
