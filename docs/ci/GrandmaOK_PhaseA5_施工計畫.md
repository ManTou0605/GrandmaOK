# GrandmaOK Phase A.5 施工計畫及 PM 決策事項

日期：2027-01-02　｜　狀態：**待審查，尚未授權施工**　｜　設計依據：[CI 技術設計](GrandmaOK_PhaseA5_CI技術設計.md)

## 1. 需要 PM 決策

全部同意時，回覆「A5-1～A5-8 採用建議」即可。

| 編號 | 問題 | 建議 | 不採用的影響 |
| --- | --- | --- | --- |
| A5-1 | 是否設定 main 保護，只有 CI 通過才能合併？ | **是。** 在 A.5.1 穩定後設定，包含管理員在內都不得略過 | CI 只能提醒，失敗仍可合併 |
| A5-2 | 稽核是否阻擋所有 PR？ | **是。** 新公告、High、正式依賴警示或接受到期都阻擋 | 有風險的套件可能在沒人注意時合併 |
| A5-3 | 102 項約束行為測試是否每個 PR 都執行？ | **是。** 只需約 1 秒，補上外鍵與主鍵的測試缺口 | 只能在階段驗收時手動確認 |
| A5-4 | 54 項突變測試與 14 項負向驗證如何執行？ | **每週、手動與階段驗收執行**，不阻擋一般 PR | 每個 PR 都執行會多等數分鐘，圖面調整也會阻擋 PR |
| A5-5 | Actions 如何固定版本？ | **只用 GitHub 官方 Actions，固定完整 Commit SHA** | 使用版本標籤較方便，但標籤內容可能被更換 |
| A5-6 | 外部人員的 PR 是否都要人工核准才能執行？ | **是，所有外部貢獻者** | 預設只有首次貢獻者需要核准 |
| A5-7 | 失敗證據保存多久？ | **30 天**，階段驗收另外歸檔 | 公開 Repository 最長 90 天 |
| A5-8 | 是否授權施工 A.5.1～A.5.4？ | **分四個 PR 施工，每個都經審查** | — |

## 2. 施工順序

| 階段 | 內容 | 完成條件 |
| --- | --- | --- |
| **A.5.1** 基本 CI | `ci.yml`、測試數量與稽核門檻 | 第 4 節驗收通過，連續 5 次執行都成功 |
| **A.5.2** 合併規則 | 在 GitHub 設定 Actions 權限與 main Ruleset。**需要 PM 操作，沒有程式異動** | 確認失敗的 PR 無法合併 |
| **A.5.3** 約束行為測試 | 102 項改寫為 Jest，加入必要檢查 | 102 項與原腳本逐項對應，既有基準不變 |
| **A.5.4** 深度驗證 | 突變測試、ER 比對、14 項負向驗證、套件簽章 | 手動執行一次，保存完整證據 |

A.5.2 必須在 A.5.1 合併並成功執行後才能設定，否則必要檢查不存在，所有 PR 都無法合併。

## 3. 預計修改檔案

| 階段 | 檔案 | 動作 |
| --- | --- | --- |
| A.5.1 | `.github/workflows/ci.yml` | 新增 |
| A.5.1 | `.github/scripts/check-test-results.mjs` | 新增，檢查測試數與略過數 |
| A.5.1 | `.github/scripts/check-audit.mjs` | 新增，套用稽核門檻 |
| A.5.1 | `.github/ci/test-baseline.json` | 新增，426、341、13 |
| A.5.1 | `.github/ci/audit-acceptance.json` | 新增，A-1 的 6 則公告與到期日 |
| A.5.1 | `backend/README.md`、開發及維護文件 | 補充 CI 說明 |
| A.5.3 | `backend/test/constraint-behavior.constraint-spec.ts` | 新增 |
| A.5.3 | `backend/test/jest-constraints.json` | 新增 |
| A.5.3 | `backend/package.json` | 只新增 `test:db:constraints` 指令，不改套件 |
| A.5.3 | `ci.yml`、`test-baseline.json` | 加入 102 項 |
| A.5.4 | `.github/workflows/deep-verification.yml` | 新增 |
| A.5.4 | `backend/test/mutation/`、`backend/test/design/` | 新增，整理既有腳本並移除寫死的路徑 |

兩個檢查腳本只使用 Node.js 內建功能，**不新增套件**。`backend/src/`、`backend/prisma/`、`package-lock.json`、Compose 與 `VerifiedTestSession` 都不修改。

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
| 12 | 同一個 PR 連續推送兩次 | 舊的執行被取消 |

其他驗收項目：

- 測試數為 426、341、13，略過 0，測試名稱與 main 相同。
- 檢查 Workflow 語法、實際 Token 權限與三個 Action 的 SHA。
- 搜尋所有日誌與證據，確認沒有測試資料庫密碼。
- 連續執行 5 次，記錄時間並更新成本估計。
- A.5.2 完成後，以失敗的測試 PR 確認無法合併。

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
2. **Settings → Rules → Rulesets：** 對 main 要求 Pull Request、`ci-required` 通過、分支為最新、解決所有對話，並禁止強制推送與刪除。核准數設為 0，原因見設計文件第 6.4 節。

## 7. 完成後的狀態

- T-08 在 A.5.2 驗收後才能結案。
- T-02 在 `npm audit signatures` 實際通過後才能更新。
- 其他未完成事項不受 A.5 影響，繼續追蹤。
- A.5 完成並經核准後，才開始 Phase B.1。
