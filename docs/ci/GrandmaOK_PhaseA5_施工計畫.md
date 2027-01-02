# GrandmaOK Phase A.5 施工計畫及 PM 決策事項

版本：**V1.2**，2027-01-02　｜　狀態：**V1.1 已通過。必須先完成 A.5.S 套件修復並合併，才能開始 A.5.1**　｜　設計依據：[CI 技術設計](GrandmaOK_PhaseA5_CI技術設計.md)

## 1. PM 決策

### 已核准（2027-01-02）

| 編號 | 決策 |
| --- | --- |
| A5-1 | 啟用 main 分支保護 |
| A5-2 | 安全稽核是必要的合併門檻 |
| A5-3 | 102 項約束行為測試納入每次 PR |
| A5-4 | 深度驗證每週、按需及階段驗收執行 |
| A5-5 | 只使用 GitHub 官方 Actions，固定完整 Commit SHA |
| A5-6 | 所有外部貢獻者的 PR 須人工核准才能執行 CI |
| A5-7 | 證據保存 30 天，階段驗收另行歸檔 |
| A5-8 | 分階段施工，每階段獨立送審 |
| CR-024～CR-026 | 設計通過，待施工驗收 |
| A5-9 | **不核准**把 `ts-jest` 加入 A-1，優先修復漏洞 |
| CR-027 | 核准，A.5.1 合併後以獨立 PR 施工 |

### 等待決策

| 編號 | 問題 | 建議 | 何時需要 |
| --- | --- | --- | --- |
| A5S-1～A5S-3 | 套件修復方式與版本，見[修復方案](../security/GrandmaOK_PhaseA5S_修復方案及測試計畫.md)第 6 節 | 採用方案 3A | 現在。未決定前 A.5.1 無法開始 |

## 2. 施工順序

| 階段與分支 | 內容 | 完成條件 |
| --- | --- | --- |
| **A.5.S** 套件修復<br>`docs/phase-a5s-dependency-remediation`（設計） | 盤點與方案設計。**施工須另外核准並使用獨立分支** | 修復方案第 4 節全部通過並合併 |
| **A.5.1** 基本 CI<br>`feature/phase-a5.1-ci-foundation` | `ci.yml`、測試數量與稽核門檻 | 第 4 節驗收通過，連續 5 次執行都成功 |
| **CR-027** 監聽器修正<br>`fix/cr-027-e2e-listener-cleanup` | 只修改 `bootstrap.e2e-spec.ts`，見第 7 節 | 第 7 節驗收通過 |
| **A.5.2** 合併規則<br>沒有分支 | 在 GitHub 設定 Actions 權限與 main Ruleset。**需要 PM 操作，沒有程式異動** | 確認失敗的 PR 無法合併 |
| **A.5.3** 約束行為測試<br>`feature/phase-a5.3-constraint-tests` | 102 項改寫為 Jest，加入必要檢查 | 102 項與原腳本逐項對應。原 780 項不變，常態基準成為 **882 項** |
| **A.5.4** 深度驗證<br>`feature/phase-a5.4-deep-verification` | 突變測試、ER 比對、14 項負向驗證、套件簽章 | 手動執行一次，保存完整證據 |

每一階段都須等待前一階段審查並合併後才能開始，也不得自行合併。

A.5.2 必須在 A.5.1 合併並成功執行後才能設定，否則必要檢查不存在，所有 PR 都無法合併。

## 3. 預計修改檔案

| 階段 | 檔案 | 動作 |
| --- | --- | --- |
| A.5.1 | `.github/workflows/ci.yml` | 新增 |
| A.5.1 | `.github/scripts/check-test-results.mjs` | 新增，檢查測試數與略過數 |
| A.5.1 | `.github/scripts/check-audit.mjs` | 新增，套用稽核門檻 |
| A.5.1 | `.github/scripts/check-required.mjs` | 新增，`ci-required` 的判定邏輯。自動測試與彙總工作共用，權限見設計第 6.8 節 |
| A.5.1 | `.github/scripts/*.test.mjs` | 新增，檢查腳本測試，使用 Node.js 內建測試功能 |
| A.5.1 | `.github/ci/audit-canary/` | 新增，漏洞樣本的 `package.json` 與 Lockfile，只供稽核，不安裝 |
| A.5.1 | `.github/ci/test-baseline.json` | 新增，426、341、13 |
| A.5.1 | `.github/ci/audit-acceptance.json` | 新增。A.5.S 修復後預計為空白清單 |
| A.5.1 | `backend/README.md`、開發及維護文件 | 補充 CI 說明 |
| A.5.3 | `backend/test/constraint-behavior.constraint-spec.ts` | 新增 |
| A.5.3 | `backend/test/jest-constraints.json` | 新增 |
| A.5.3 | `backend/package.json` | 只新增 `test:db:constraints` 指令，不改套件 |
| A.5.3 | `ci.yml`、`test-baseline.json` | 加入 102 項 |
| A.5.4 | `.github/workflows/deep-verification.yml` | 新增 |
| A.5.4 | `backend/test/mutation/`、`backend/test/design/` | 新增，整理既有腳本並移除寫死的路徑 |

檢查腳本只使用 Node.js 內建功能，**不新增套件**。`backend/src/`、`backend/prisma/`、`package-lock.json`、Compose 與 `VerifiedTestSession` 都不修改。

## 4. 驗收與測試策略

CI 必須證明它**會失敗**，不只是會通過。以下在不合併的測試 PR 執行，完成後關閉：

| # | 刻意製造的情況 | 預期 |
| --- | --- | --- |
| 1 | TypeScript 型別錯誤 | `quality` 失敗 |
| 2 | ESLint 警告 | `quality` 失敗 |
| 3 | 一項 Unit Test 斷言錯誤 | `quality` 失敗，證據可下載 |
| 4 | 刪除一項測試、略過一項測試 | 數量檢查失敗 |
| 5 | 一項 E2E Test 斷言錯誤 | `database` 失敗，資料庫仍會關閉 |
| 6 | 生命週期測試改在 E2E 之後執行 | 被防呆拒絕 |
| 7 | 測試連線改為 5433 Port | 連線前被拒絕 |
| 8 | 從接受清單移除一則公告 | `audit` 失敗 |
| 9 | 接受期限改為過去的日期 | `audit` 失敗 |
| 10 | 稽核來源改為無法連線的位址 | 失敗，標示「無法評估」 |
| 11 | 讓一個工作被略過 | `ci-required` 失敗 |
| 12 | 同一個 PR 連續推送兩次 | 舊的執行被取消，舊結果不能用於合併 |

CR-024～CR-026 補充案例：

| # | 情況 | 預期 | 階段 |
| --- | --- | --- | --- |
| 13 | 稽核判定 T01～T39 | 符合設計文件第 6.3.5、6.8 節 | A.5.1 |
| 14 | 在測試 PR 的 `.npmrc` 加入 `omit=dev` | 完整稽核仍包含開發依賴 | A.5.1 |
| 15 | 三項結果分別為 failure、cancelled、skipped、空白 | `ci-required` 每一種都失敗 | A.5.1 |
| 16 | 工作清單少一項，或輸出的 Commit 不同 | `ci-required` 失敗 | A.5.1 |
| 17 | `database` 在測試途中失敗 | 證據仍上傳，容器與網路都已移除 | A.5.1 |
| 18 | main 有新的合併後，舊 PR 直接合併 | 被要求更新分支 | A.5.2 |
| 19 | 直接推送、強制推送、刪除 main | 都被拒絕。強制推送與刪除先以規則設定及拋棄式分支驗證，不對 main 冒險操作 | A.5.2 |
| 20 | 突變五種分類各製造一個案例 | 分類正確，只有 Assertion Failed 算偵測到 | A.5.4 |
| 21 | CR-010 專項驗證 A、B | 原版通過，突變後失敗 | A.5.4 |
| 22 | 突變測試時關閉資料庫 | 歸類為 Infrastructure Error，整次失敗 | A.5.4 |

其他驗收項目：

- 測試數為 426、341、13，略過 0，測試名稱與 main 相同，斷言沒有弱化。
- 檢查腳本測試獨立統計：稽核判定 T01～T39、測試結果檢查與彙總判定各自列出數量。
- 檢查 Workflow 語法、實際 Token 權限與三個 Action 的 SHA。
- 搜尋所有日誌與證據，確認沒有測試資料庫密碼。
- 實際 GitHub Actions 連續 5 次完整成功，記錄時間並更新成本估計。中間任何一次失敗都重新計算。
- 5 次都統計 `MaxListenersExceededWarning` 的數量與來源，保留完整日誌。
- A.5.2 完成後，以失敗的測試 PR 確認無法合併，並以成功的 PR 確認可以正常合併。

## 5. Rollback

| 情況 | 處理 |
| --- | --- |
| CI 誤擋合併 | 先查明原因並修正。**不得以刪除測試或放寬門檻解決** |
| 需要停用 CI | **1. PM 先從 Ruleset 移除 `ci-required`。2. 再停用或 Revert Workflow。** 順序相反會使所有 PR 卡在等待檢查 |
| 深度驗證有問題 | 直接停用該 Workflow，不影響 PR |
| A.5.3 有問題 | Revert 該 PR，既有 426、341、13 項不受影響 |

CI 不部署，也不連線任何持久資料庫，因此復原不涉及資料。停用期間恢復手動完整測試，並記錄於《PM 決策紀錄》。

## 6. 需要 PM 在 GitHub 操作（A.5.2）

工程端沒有讀取或修改 Actions 一般設定的權限。施工時會提供逐步說明：

1. **Settings → Actions → General：** 只允許 GitHub 官方 Actions、要求完整 SHA、所有外部貢獻者都需要核准、Token 預設唯讀、保存期限 30 天。
2. **Settings → Rules → Rulesets：** 依設計文件第 5.5 節設定。核准數為 0，必要檢查 `ci-required` 的來源選擇 **GitHub Actions**，Bypass list 保持空白。
3. 完成後提供設定截圖與匯出的 Ruleset JSON，作為基準保存。緊急解除程序見設計文件第 5.5 節。

## 7. CR-027（已核准，A.5.1 合併後施工）

| 項目 | 內容 |
| --- | --- |
| 問題 | `waitForStart()` 每收到一段輸出就新增 `exit` 監聽器，沒有移除，產生 6 行 `MaxListenersExceededWarning` |
| 修改範圍 | 只有 `backend/test/bootstrap.e2e-spec.ts` 的 `waitForStart()` |
| 做法 | 在迴圈外只等待一次 `exit`，迴圈內重複使用。不提高監聽器上限，也不隱藏警告 |
| 不變項目 | 測試名稱、數量與斷言。後端程式不修改 |
| 試驗 | 在拋棄式副本套用後，該檔案 14 項全部通過，警告由 6 行降為 0 |
| 必須正確處理 | 正常啟動、提前結束、錯誤、逾時。四種情況結束後都要釋放監聽器與程序資源 |
| 風險 | 低。須確認程序提前結束時測試仍會失敗 |
| 驗收 | Bootstrap 14 項與完整 E2E 341 項通過，GitHub Actions 通過，警告 0。並刻意製造提前結束、錯誤與逾時，確認測試失敗且資源已釋放 |
| 時程 | 以獨立 PR `fix/cr-027-e2e-listener-cleanup` 在 A.5.1 合併後施工，獨立審查，不混入 A.5.1 |
| 不施工的影響 | 警告持續出現，可能掩蓋日後真正的監聽器洩漏 |

## 8. 各階段交付

施工與驗收報告、修改清單與完整 Git Diff、基準及最新 Commit SHA、原始日誌與數量、正向及負向證據、GitHub Actions 執行連結、權限與資料庫隔離證據、已知限制、Rollback 方案，以及更新後的進度與 CR 紀錄。

## 9. 完成後的狀態

- T-08 在 A.5.2 驗收後才能結案。
- T-02 在 `npm audit signatures` 實際通過後才能更新。
- 其他未完成事項不受 A.5 影響，繼續追蹤。
- CR-024～CR-026 在對應階段施工並驗收後才能結案。
- A.5 全部完成並經 Reviewer 正式結案後，才開始 Phase B.1。
