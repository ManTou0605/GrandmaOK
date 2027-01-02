# GrandmaOK Phase A.5 GitHub Actions CI 技術設計

| 項目 | 內容 |
| --- | --- |
| 版本、日期 | V1.0，2027-01-02 |
| 基準 | main `3b286e1563ac3e1f96afcf1343f4e626cdbfffb8` |
| 狀態 | **待 Reviewer 審查。只有設計，沒有建立 Workflow，Repository 目前沒有 CI** |
| 相關文件 | [施工計畫及 PM 決策事項](GrandmaOK_PhaseA5_施工計畫.md)、[流程架構圖](../architecture/GrandmaOK_CIPipeline_V1.0.drawio) |

## 1. 設計摘要

- 每個 Pull Request 自動執行三個獨立工作：**程式品質、資料庫測試、套件稽核**。全部成功後，彙總檢查 `ci-required` 才會通過。
- 測試資料庫沿用現有的 `compose.test.yaml` 與 `VerifiedTestSession`。每次都在全新的虛擬機器建立，用完即銷毀。
- 不使用任何 Secret，權限只有讀取程式碼，沒有部署工作。
- 較慢的突變測試、ER 比對與套件簽章放在每週及手動執行的**深度驗證**。

![CI 流程架構圖](../architecture/GrandmaOK_CIPipeline_V1.0.png)

## 2. 現況盤點

| 項目 | 現況 | 對設計的影響 |
| --- | --- | --- |
| Workflow | 沒有 `.github` 目錄，Workflow 數為 0 | 從零建立 |
| main 保護 | 沒有 Branch Protection 或 Ruleset | 目前可以直接推送到 main。必須另外設定，CI 才能阻擋合併 |
| Repository | **公開** | 標準執行環境免費；但日誌與證據可能被外部看到，任何人都可以 Fork 並送出 PR |
| Secret scanning、Push protection | 已開啟 | 保留 |
| Dependabot 安全更新 | 關閉 | 不變更。版本異動仍須審查 |
| 測試資料庫 | 固定 `127.0.0.1:5434`，由 `cluster_name` 識別身分 | 不能直接改用其他位址，也不應放寬防呆 |
| CR-023 與突變測試腳本 | **不在 Repository**，且含寫死的路徑 | 納入 CI 前必須整理並審查 |
| Actions 一般設定 | 工程端沒有讀取權限 | 由 PM 在 Settings 確認，見施工計畫 |

### 流程預演

在 main `3b286e1` 依設計順序執行一次。環境為雲端 Linux，4 核心、16 GB、Ubuntu 24.04、Node.js 22.24.0、npm 10.9.9、PostgreSQL 17.12，並設定 `NODE_ENV=test`、`LC_ALL=C.UTF-8`。**這不是 GitHub Actions 的執行結果。**

| 步驟 | 結果 | 時間 |
| --- | --- | --- |
| `npm ci` | 通過 | 13 秒 |
| Prisma Validate、Generate | 通過 | 2 秒 |
| TypeScript、ESLint、Build | 通過 | 4、5、3 秒 |
| Unit Test | 426／426，略過 0 | 3 秒 |
| 啟動測試資料庫 | 通過 | 3 秒，不含下載映像 |
| Migration 生命週期 | 13／13 | 17 秒 |
| `test:db:check` | 通過 | 2 秒 |
| E2E Test | 341／341 | 34 秒 |
| 在已使用過的資料庫再次執行生命週期測試 | **依防呆設計被拒絕** | 1 秒 |
| 約束行為測試 | 102／102 | 1 秒 |
| ER 四方比對、負向驗證 | 差異 0、14／14 | 2、6 秒 |
| 突變測試 | 54／54，其中 1 項為逾時 | 約 3 分鐘（依序執行的合計） |
| `npm audit` | High 0、Moderate 19、正式依賴 0 | 2 秒 |
| `npm audit signatures` | **未完成**，雲端網路封鎖驗證主機 | — |

部分步驟是同時執行，時間只供估算。所有輸出都沒有出現測試資料庫密碼。

## 3. CI Pipeline

### 3.1 觸發時機

| Workflow | 觸發 | 用途 |
| --- | --- | --- |
| `ci.yml` | 以 main 為目標的 `pull_request` | 合併前檢查 |
| `ci.yml` | 推送到 main | 確認合併後的結果 |
| `deep-verification.yml` | 每週一次、手動 | 深度驗證 |

- 不設定路徑過濾。GitHub 對因路徑過濾而略過的必要檢查會一直顯示 Pending，反而使 PR 無法合併。文件 PR 也執行完整檢查。
- 定期執行只使用 main 的版本。

### 3.2 `ci.yml` 的工作

三個工作平行執行，各自使用獨立的虛擬機器。工作內的步驟依序執行，任何一步失敗就停止。

| 工作 | 步驟 | 逾時 |
| --- | --- | --- |
| `quality` | 1. `npm ci`<br>2. `prisma validate`、`prisma generate`<br>3. `tsc --noEmit`<br>4. `npm run lint`（0 警告）<br>5. Unit Test 與數量檢查<br>6. `npm run build` | 10 分鐘 |
| `database` | 1. `npm ci`、`prisma generate`<br>2. 產生隨機密碼，啟動空白測試資料庫<br>3. Migration 生命週期測試（必須最先執行）<br>4. `test:db:check`<br>5. E2E Test 與數量檢查<br>6. 約束行為測試（A.5.3 加入）<br>7. 無論成敗都執行 `test:db:down` | 15 分鐘 |
| `audit` | 依 Lockfile 執行 `npm audit`，套用第 6.3 節門檻。不安裝套件 | 5 分鐘 |
| `ci-required` | 確認以上三項結果**都是 success** | 2 分鐘 |

- **彙總工作必須使用 `if: always()`，並逐一檢查結果。** GitHub 把被略過的工作視為成功。如果不逐一檢查，前面的工作失敗時，彙總可能被略過而誤判為通過。
- `prisma validate`、`prisma generate` 需要 `DATABASE_URL` 存在但不會連線，因此使用無法連線的假值。
- 沒有使用 `migrate dev`、`migrate reset`、`db push`。Migration 只透過專案既有的 `test:db:*` 指令執行。

### 3.3 `deep-verification.yml` 的工作

| 工作 | 內容 | 逾時 |
| --- | --- | --- |
| `mutation` | 54 項突變測試，在拋棄式副本執行 | 20 分鐘 |
| `design-consistency` | ER、Migration、Prisma Schema、測試資料庫四方比對，以及 14 項負向驗證 | 10 分鐘 |
| `supply-chain` | `npm audit signatures`，以及與 PR 相同的稽核門檻 | 10 分鐘 |

深度驗證不是每個 PR 的必要檢查。以下情況必須手動執行，並把結果附在審查資料：階段驗收、修改 Schema、Migration 或 ER，以及修改註冊、驗證、錯誤處理等安全程式。

## 4. 測試環境

| 項目 | 設計 |
| --- | --- |
| 作業系統 | 固定 `ubuntu-24.04`。不使用 `ubuntu-latest`，它已改指 Ubuntu 26.04，日後也會再變動 |
| Node.js | 固定 `22.24.0`，內含 npm 10.9.9，與目前驗證的版本相同。升級屬於 T-07，不在本階段 |
| 環境變數 | `NODE_ENV=test`、`LC_ALL=C.UTF-8`、`TZ` 不設定（維持 UTC） |
| Shell | 明確指定 `bash`，才會啟用 `pipefail`。否則測試失敗可能被後面的日誌指令蓋掉 |
| 套件快取 | **不使用。** `npm ci` 只需約 13 秒，不值得承擔快取被污染的風險 |

### 4.1 測試資料庫隔離

1. **每個工作使用自己的虛擬機器**，因此 PostgreSQL、5434 Port 與 Docker 都不共用。只有 `database` 工作會啟動資料庫。
2. 使用 `npm run test:db:up` 啟動 `compose.test.yaml`，不使用 GitHub 的 Service Container。Service Container 現在也能自訂啟動指令，但會形成第二份設定，容易與本機不一致。
3. 密碼每次隨機產生，寫入 `backend/.env.test`，並在日誌遮蔽。它只對該次的本機資料庫有效，不存入 GitHub Secrets。
4. 生命週期、E2E 與約束測試**依序執行**，都使用 `--runInBand`。既有的執行鎖會拒絕第二個測試程序，這層保護不移除。
5. 連線前驗證網址，連線後驗證資料庫、帳號與 `cluster_name`。**不放寬 `VerifiedTestSession`，也不新增 CI 專用的略過條件。**
6. CI 沒有開發或正式資料庫的連線資訊，也不啟動 `compose.yaml`。

`postgres:17` 是會更新的標籤，可能在沒有修改程式時改變小版本。本階段不改 Compose 設定，但每次都把實際版本與映像摘要寫入日誌，方便追查。

## 5. GitHub Actions 安全設計

### 5.1 權限與 Secrets

- Workflow 最上層設定 `permissions: {}`，各工作只給 `contents: read`。`ci-required` 不需要任何權限。
- 取出程式碼時設定 `persist-credentials: false`，避免後續的套件腳本取得 Token。
- **不建立、不讀取任何 Secret。** 日後若需要，必須另案審查。
- 不輸出 `.env.test`、完整環境變數或 `docker inspect` 結果。

### 5.2 第三方 Actions

只使用三個 GitHub 官方 Actions，並固定完整 Commit SHA：

| Action | 版本 | Commit SHA |
| --- | --- | --- |
| `actions/checkout` | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| `actions/setup-node` | v7.1.0 | `949feb2413d6458794dcd2491c4babbbce0c15c1` |
| `actions/upload-artifact` | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |

- 2027-01-02 已從官方 Repository 取得這些 SHA，施工時須再次核對。三者都使用 Node.js 24 執行，這是 Action 本身的環境，**不影響專案使用 Node.js 22**。
- `setup-node` 另有 2026-12-01 發布的 v7.2.0。建議先用發布較久的 v7.1.0，本專案不需要新功能。
- 在 Repository 設定只允許 GitHub 官方 Actions，並開啟「必須固定完整 SHA」。
- 更新由人工提出 PR，說明版本差異並重新審查，每月與套件維護一起檢查。
- GitHub 已提供 Workflow Lockfile，能進一步鎖定 Action 的間接依賴。上述三個 Action 都是單一 JavaScript 程式，沒有再引用其他 Action，因此先採用 SHA。日後若使用複合式 Action，再改用 Lockfile。

### 5.3 不可信任的 Pull Request

Repository 是公開的，任何人都能送出含惡意程式的 PR。

| 風險 | 控制 |
| --- | --- |
| 竊取 Secret 或寫入權限 | 只使用 `pull_request`。Fork 的 PR 只有唯讀 Token，也拿不到 Secret |
| 取得主 Repository 的高權限 | **禁止使用 `pull_request_target` 與 `workflow_run`** |
| 消耗資源、執行惡意程式 | 所有外部貢獻者的 PR 都必須人工核准才能執行 |
| 修改 Workflow 或門檻來通過檢查 | 修改 `.github/`、測試基準或稽核接受清單時，Reviewer 必須逐行審查。自動檢查無法防止這種情況 |
| 從 PR 標題或分支名稱注入指令 | 不把這些文字放進指令。需要時先存入環境變數 |
| 自架主機被入侵 | 不使用自架執行環境 |

### 5.4 執行控制

- **Concurrency：** 同一個 PR 有新 Commit 時，取消舊的執行。推送到 main 時以 Commit SHA 分組，不取消，確保每次合併都有紀錄。
- **Timeout：** 每個工作都設定逾時，見第 3 節。GitHub 預設值過長，不使用。
- **部署：** 沒有部署工作、Environment 或雲端憑證。CI 不會連線正式環境，也不執行開發或正式資料庫的 Migration。

## 6. 測試及品質門檻

### 6.1 測試基準

| 測試 | 基準 | 執行時機 | 失敗時 |
| --- | --- | --- | --- |
| Unit Test | 426 | 每個 PR、main | 阻擋合併 |
| E2E Test | 341 | 每個 PR、main | 阻擋合併 |
| Migration 生命週期 | 13 | 每個 PR、main | 阻擋合併 |
| 約束行為測試（CR-023） | 102 | 每個 PR、main（建議） | 阻擋合併 |
| Mutation Testing | 54 | 每週、手動、階段驗收 | 阻擋階段驗收 |
| ER 與 Migration 負向驗證（CR-023） | 14 | 每週、手動、Schema 或 ER 變更 | 阻擋階段驗收 |

**只看測試成功並不夠**，因為刪除或略過測試也會成功。CI 會從 Jest 的 JSON 結果檢查：

1. 通過數不低於基準檔的數量，失敗、略過與 todo 都是 0。
2. 新增測試時，在同一個 PR 提高基準。
3. 降低基準必須在 PR 說明原因，並經 Reviewer 核准。

數量檢查無法發現「刪一項、補一項」，因此 CI 也會保存測試名稱清單，供 Reviewer 比對。

### 6.2 CR-023 測試評估

| | 102 項約束行為測試 | 14 項負向驗證 |
| --- | --- | --- |
| 驗證對象 | 資料庫是否真的拒絕不合法資料 | ER 比對工具能否發現錯誤 |
| 現有測試的缺口 | 現有檢查涵蓋 6 個 CHECK 與 2 個唯一索引的定義，以及 7 個外鍵的刪除規則。**102 項補上全部 16 個外鍵的刪除、更新與參照完整性，以及 11 個主鍵** | 現有測試沒有比對 ER |
| 執行時間 | 約 1 秒 | 連同四方比對約 8 秒 |
| 維護成本 | 低。資料表變更時更新 | 較高。依賴 Draw.io 圖面結構與 Python，圖面調整就可能失敗 |
| **建議** | **納入每個 PR 的必要檢查** | **納入深度驗證，不阻擋一般 PR** |

102 項改寫為獨立的 Jest 測試，不混入 E2E 的 341 項，既有基準才能持續比對。它直接使用 `VerifiedTestSession`，在單一交易內執行並復原。檔名不可使用 `.db-spec.ts`，否則會被生命週期測試一起執行，改變 13 項的基準。

14 項必須與四方比對一起執行，單獨執行沒有意義。

**Mutation Testing 的限制：** 腳本以原始碼文字尋找修改位置，程式重構後可能找不到。找不到時必須視為失敗並更新腳本，不得略過。報告須分開列出「斷言失敗」與「逾時」，目前有 1 項屬於逾時。

### 6.3 套件稽核門檻

| 情況 | 結果 |
| --- | --- |
| 任何 High 或 Critical | **失敗** |
| 正式依賴有任何警示 | **失敗** |
| 接受清單以外的公告或受影響套件 | **失敗** |
| 接受期限已過（目前為 2027-02-02） | **失敗**，必須重新評估 |
| 只有接受清單內、尚未到期的項目 | 通過，並在摘要列出數量與到期日 |
| 無法連線或結果無法解析 | **失敗，標示為「無法評估」**。可以重新執行，不得視為通過 |

**既有 19 項 Moderate 的接受方式：** 建立有版本控制的接受清單，記錄公告編號、套件、等級、理由、核准人與到期日。初始內容是 PM 已核准的 A-1，共 6 則公告：

| 套件 | 公告 |
| --- | --- |
| `glob` | GHSA-3g3m-2fjr-6pw4、GHSA-ph72-6qx5-m2gq、GHSA-qxr8-q827-836c、GHSA-w4g8-mp59-hhc3（Low） |
| `minimatch` | GHSA-c859-jr93-m5j4、GHSA-g3hv-75wg-m249 |

19 是受影響的套件數，不是公告數，因此不能只檢查總數。修改清單必須有 PM 決策紀錄。

**這個門檻看不到 Prisma 內嵌的 `effect`（T-04）**，稽核通過不代表該風險已解除。CI 也不執行 `npm audit fix`。

**公告可能在沒有修改程式時出現**，使所有 PR 無法合併。這時應另開 PR 修復，或由 PM 核准後加入接受清單，不得關閉檢查。

`npm audit signatures` 先放在深度驗證。首次在 GitHub 成功執行並留下日誌後，才能更新 T-02 的狀態。

### 6.4 PR 合併條件

1. `ci-required` 在**最新 Commit** 通過。
2. PR 分支包含最新的 main。測試的是合併後的內容，不是舊基準。
3. 所有 Review 對話都已解決。
4. Reviewer 核准的 Commit SHA 與 PR Head 相同，並有 PM 的合併授權。**這一項仍由人工確認。**
5. 不允許強制推送或刪除 main，也不允許直接推送。

**不建議要求 GitHub 上的核准數。** 目前的 Reviewer（ChatGPT）不在 GitHub 上送出核准，PR 又由您的帳號建立，而 GitHub 不允許作者核准自己的 PR，設定後將無法合併。日後有第二位成員時再開啟。

### 6.5 失敗證據

| 證據 | 保存條件 | 期限 |
| --- | --- | --- |
| 各步驟日誌、Jest JSON、測試名稱清單 | 每次執行，包含失敗 | 30 天（建議） |
| PostgreSQL 容器日誌、版本與映像摘要 | 只在 `database` 失敗時 | 30 天 |
| `npm audit` JSON 與門檻判定 | 每次執行 | 30 天 |
| 工作摘要（測試數、稽核結果、Commit SHA） | 每次顯示在執行頁面 | 依 GitHub 設定 |

- 上傳時只列出明確的檔案，不上傳整個目錄，並先確認內容不含測試資料庫密碼。
- **公開 Repository 的日誌與證據可能被外部人員看到**，不得包含真實個資或憑證。目前測試只使用假資料。
- 階段驗收的證據會超過保存期限，須另外下載並放入審查資料。
- 測試失敗後不自動重試。重新執行前先保留第一次的日誌，間歇性失敗必須建立 CR 追蹤。

## 7. 執行成本

| 項目 | 估計 |
| --- | --- |
| 每個 PR 的等待時間 | 約 2～4 分鐘。由預演時間加上主機啟動、下載映像與套件推估，**須以首次實際執行更新** |
| 每次使用的執行時間 | 約 4～7 分鐘，三個工作合計 |
| 每週深度驗證 | 約 6～10 分鐘 |
| 費用 | **0 元。** 公開 Repository 使用標準執行環境免費 |
| 證據空間 | 預期每次少於 5 MB |

如果 Repository 改成私有，會開始計入免費額度，額度用完後依分鐘計費。屆時須重新評估。

## 8. 風險分析

| 風險 | 等級 | 控制 |
| --- | --- | --- |
| 沒有設定 main 保護，CI 失敗仍可合併 | **高** | A.5.2 設定 Ruleset。完成前不得宣稱 CI 能阻擋合併 |
| PR 同時修改程式與 CI 門檻 | 中 | Reviewer 逐行審查 `.github/`、基準與接受清單 |
| 稽核到期或出現新公告，阻擋全部 PR | 中 | 每月評估、第 6.3 節的處理方式 |
| Docker Hub 或 npm 暫時無法使用 | 中 | 顯示失敗並人工重跑，不自動略過 |
| 雲端主機較慢，時間敏感的測試間歇失敗 | 中 | A.5.1 連續執行 5 次驗證穩定度，不以放寬測試解決 |
| CI 通過被誤認為可以上線 | 中 | CI 不涵蓋 Windows、Prisma Studio、正式主機效能與 CR-021 |
| Action 供應鏈攻擊 | 低 | 固定 SHA、只用官方 Actions、唯讀權限、沒有 Secret |
| `postgres:17` 更新造成差異 | 低 | 記錄版本與映像摘要 |
| 定期工作停止執行而沒有發現 | 低 | 每月維護時確認最近一次執行日期 |

等級是工程端的評估。

## 9. 不在本階段

不實作登入、JWT、Session 或權限 Guard；不修改 Prisma Schema 或 Migration；不移除 `overrides`；不升級 Node.js；不修改正式部署設定；不開放正式環境的註冊與 Swagger；不加入 Windows 工作。T-01 的 Windows 驗收仍須在您的電腦執行。

## 10. 參考資料

- [GitHub Actions 安全使用指引](https://docs.github.com/en/actions/reference/security/secure-use)
- [必要檢查的疑難排解](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks)
- [Repository 的 Actions 設定](https://docs.github.com/en/enterprise-cloud@latest/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)
- [GitHub Actions 計費](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [Service Container 自訂啟動指令](https://github.blog/changelog/2026-04-02-github-actions-early-april-2026-updates/)
- [Workflow Lockfile](https://github.blog/changelog/2026-10-28-github-actions-workflow-lockfiles-are-generally-available)
- [`pull_request_target` 預設封鎖](https://github.blog/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo)
