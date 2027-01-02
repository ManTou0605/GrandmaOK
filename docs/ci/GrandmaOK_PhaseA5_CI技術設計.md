# GrandmaOK Phase A.5 GitHub Actions CI 技術設計

| 項目 | 內容 |
| --- | --- |
| 版本、日期 | **V1.3，2027-01-02** |
| 基準 | main `1711d05942689b167ff42654eaea10ba0d6b47f3`（V1.2 基準為 `7746421`） |
| 狀態 | **V1.2 已通過。V1.3 只調整施工範圍，判定規則不變。仍只有設計，沒有建立 Workflow，Repository 目前沒有 CI。A.5.S 合併後才能開始 A.5.1** |
| 相關文件 | [施工計畫及 PM 決策事項](GrandmaOK_PhaseA5_施工計畫.md)、[流程架構圖](../architecture/GrandmaOK_CIPipeline_V1.1.drawio) |

| 版本 | 異動 |
| --- | --- |
| V1.0 | 初版（Commit `90418dc`） |
| V1.1 | CR-024：第 6.3 節稽核判定規則與測試案例。CR-025：第 3.2、5.5、6.4 節彙總檢查與合併保護。CR-026：第 6.5、6.6 節突變分類、CR-010 專項驗證與 E2E 警告追蹤 |
| V1.2 | 依 PM 決策補充第 6.8 節 A.5.1 施工要求；A5-9 不核准，接受清單不列入 `ts-jest`；CR-027 已核准 |
| V1.3 | V1-4：102 項約束測試由 A.5.3 併入 A.5.1 的 `database`。V1-5：`deep-verification.yml` 延後，期間人工執行，A5-4 不取消。A.5.S 合併後稽核接受清單為空白 |

## 1. 設計摘要

- 每個 Pull Request 自動執行三個獨立工作：**程式品質、資料庫測試、套件稽核**。全部成功後，彙總檢查 `ci-required` 才會通過。
- 測試資料庫沿用現有的 `compose.test.yaml` 與 `VerifiedTestSession`。每次都在全新的虛擬機器建立，用完即銷毀。
- 不使用任何 Secret，權限只有讀取程式碼，沒有部署工作。
- 較慢的突變測試、ER 比對與套件簽章放在每週及手動執行的**深度驗證**。

![CI 流程架構圖](../architecture/GrandmaOK_CIPipeline_V1.1_01.png)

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
| 突變測試 | 53 項測試失敗、1 項逾時，分類見第 6.5 節 | 約 3 分鐘（依序執行的合計） |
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
- `ci.yml` 不提供手動觸發，避免同一個 Commit 出現來源不同的 `ci-required`。

### 3.2 `ci.yml` 的工作

三個工作平行執行，各自使用獨立的虛擬機器。工作內的步驟依序執行，任何一步失敗就停止。

| 工作 | 步驟 | 逾時 |
| --- | --- | --- |
| `quality` | 1. `npm ci`<br>2. `prisma validate`、`prisma generate`<br>3. `tsc --noEmit`<br>4. `npm run lint`（0 警告）<br>5. Unit Test 與數量檢查<br>6. `npm run build` | 10 分鐘 |
| `database` | 1. `npm ci`、`prisma generate`<br>2. 產生隨機密碼，啟動空白測試資料庫<br>3. Migration 生命週期測試（必須最先執行）<br>4. `test:db:check`<br>5. E2E Test 與數量檢查<br>6. 約束行為測試（A.5.3 加入）<br>7. 無論成敗都執行 `test:db:down` | 15 分鐘 |
| `audit` | 依 Lockfile 執行 `npm audit`，套用第 6.3 節判定規則。不安裝套件 | 5 分鐘 |
| `ci-required` | 確認以上三項結果**都是 success** | 2 分鐘 |

- `quality`、`database`、`audit` 都取出同一個 Commit（`github.sha`），並輸出實際測試的 Commit、基準與 PR Head。

#### `ci-required` 判定規則（CR-025）

設定 `needs: [quality, database, audit]` 與 `if: always()`。GitHub 把被略過的工作視為成功，因此不能只依賴 `needs`。

| 檢查 | 通過條件 |
| --- | --- |
| 工作清單 | 恰好是 `quality`、`database`、`audit` 三項，缺少或多出都失敗 |
| 每一項結果 | 都是 `success`。`failure`、`cancelled`、`skipped`、空白或其他值都失敗 |
| 測試的 Commit | 三項輸出都存在，且都等於 `github.sha` |
| PR Head | PR 事件中，合併 Commit 的第二個父 Commit 等於這次事件的 PR Head |
| 合併基準 | 三項記錄的第一個父 Commit 相同，並寫入工作摘要 |

- 三個工作取出程式碼時使用 `fetch-depth: 2`，才能讀取父 Commit。`ci-required` 只使用前面工作的輸出判定，並取出判定腳本執行，權限見第 6.8 節（V1.2 修正）。
- 推送到 main 時沒有 PR Head，只檢查三項結果與 Commit 相同。
- 三個工作都不得設定 `continue-on-error`，否則失敗會被回報成 success。
- `prisma validate`、`prisma generate` 需要 `DATABASE_URL` 存在但不會連線，因此使用無法連線的假值。
- 沒有使用 `migrate dev`、`migrate reset`、`db push`。Migration 只透過專案既有的 `test:db:*` 指令執行。

### 3.3 `deep-verification.yml` 的工作

| 工作 | 內容 | 逾時 |
| --- | --- | --- |
| `mutation` | 54 項突變測試與 CR-010 專項驗證，在拋棄式副本執行，結果分成五類 | 20 分鐘 |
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

- Workflow 最上層設定 `permissions: {}`，各工作只給 `contents: read`。`ci-required` 也只有這一項，用於取出判定腳本（V1.2 修正，見第 6.8 節）。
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

### 5.5 main Ruleset（CR-025）

| 設定 | 值 |
| --- | --- |
| 對象、狀態 | 預設分支 main，Active |
| Bypass list | **空白。** 管理員、App 與 Deploy key 都不列入 |
| Require a pull request | 開啟，核准人數 0，必須解決所有對話 |
| Require status checks | 只有 `ci-required`，**來源指定為 GitHub Actions** |
| Require branches to be up to date | 開啟 |
| Block force pushes、Restrict deletions | 開啟 |
| 直接推送 | 由「必須使用 PR」阻擋 |

- **檢查名稱必須唯一。** 任何其他 Workflow 都不得有名為 `ci-required` 的工作。指定來源能排除其他 App，但**無法區分同樣由 GitHub Actions 執行的另一個 Workflow**，因此新增或修改 Workflow 時，Reviewer 必須檢查工作名稱。
- 只把彙總檢查設為必要，不另外加入三個子工作，避免日後改名使 PR 卡住。
- **Ruleset 不能阻止擁有者修改 Ruleset 本身。** 「沒有繞過權限」是指日常合併沒有例外；解除保護必須走以下程序。

**緊急解除保護**

1. 提出原因、影響範圍與預計恢復時間，**取得 PM 書面核准**。
2. 匯出並保存解除前的 Ruleset JSON 與截圖。
3. 只解除必要的規則，不刪除整個 Ruleset。記錄操作人與時間。
4. 完成後立即恢復，再次匯出並與解除前比對，必須完全相同。
5. 對期間合併的 Commit 補跑完整 CI，由 Reviewer 事後審查，並記錄在《PM 決策紀錄》。

## 6. 測試及品質門檻

### 6.1 測試基準

| 測試 | 基準 | 執行時機 | 失敗時 |
| --- | --- | --- | --- |
| Unit Test | 426 | 每個 PR、main | 阻擋合併 |
| E2E Test | 341 | 每個 PR、main | 阻擋合併 |
| Migration 生命週期 | 13 | 每個 PR、main | 阻擋合併 |
| 約束行為測試（CR-023） | 102 | 每個 PR、main（A.5.3 起） | 阻擋合併 |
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

**Mutation Testing 的限制：** 腳本以原始碼文字尋找修改位置，程式重構後可能找不到。這時歸類為 Invalid Mutation，必須更新腳本，不得略過。

### 6.3 套件稽核判定（CR-024）

由 `check-audit.mjs` 判定。腳本只讀取資料，不安裝、不修改套件，**也不執行 `npm audit fix`**。

#### 6.3.1 輸入

| 輸入 | 取得方式 |
| --- | --- |
| 完整依賴 | `npm audit --json --include=dev --include=optional --include=peer` |
| 正式依賴 | `npm audit --json --omit=dev` |
| 實際版本與路徑 | `package-lock.json` |
| 核准紀錄 | `.github/ci/audit-acceptance.json` |
| 目前時間 | 執行主機的 UTC 時間 |

兩次稽核都明確指定官方 Registry 與 `--audit-level=info`，並記錄結束代碼。**這是必要的：** 實測在 `.npmrc` 加入一行 `omit=dev`，完整稽核就會變成 0 項且成功；加入 `audit-level=critical`，有 19 項警示時仍回報成功。明確指定 `--include=dev` 後恢復為 19 項。

#### 6.3.2 判定結果

| 結果 | 結束代碼 | CI |
| --- | --- | --- |
| `PASS`：沒有警示，或全部符合有效的核准紀錄 | 0 | 通過 |
| `BLOCKED`：資料完整，但有不允許的風險 | 1 | 阻擋 |
| `UNEVALUABLE`（無法評估）：資料不完整或互相矛盾 | 2 | 阻擋 |

同時有兩種問題時回報「無法評估」，並列出全部原因。結束代碼 0 以外都會使工作失敗。

#### 6.3.3 判定順序

1. **確認資料完整。** 兩份 JSON 都能解析，`auditReportVersion` 為 2，必要欄位存在，明細數等於總數，依賴數大於 0，且結束代碼與內容相符。完整稽核必須包含開發依賴。任一不符即為無法評估。
2. **檢查正式依賴。** 正式稽核有任何警示，不論等級都阻擋。另外由 Lockfile 走訪正式依賴；受影響的套件只要出現在這個範圍也阻擋。
3. **檢查等級。** 任何 High 或 Critical 都阻擋，**即使列在核准清單也不接受**。未知等級為無法評估。
4. **分開直接公告與間接受影響套件。** `via` 中的物件是直接漏洞公告，文字是指向另一個受影響套件。
5. **逐項核對直接公告。** 公告編號、套件名稱、等級、每個安裝位置、實際版本、依賴來源、核准紀錄與期限全部符合才接受。
6. **追溯間接套件。** 沿 `via` 走訪到至少一則直接公告。走到不存在的套件，或找不到任何公告，為無法評估。
7. **處理循環。** 每個套件只走訪一次。循環中只要能追溯到公告就正常判定；整個循環都沒有公告時為無法評估。

- **不以警示總數判斷。** 總數只用來確認 JSON 前後一致，並顯示在摘要。
- 不使用 `effects` 建立關係，因為實際資料並不完整。例如 `@jest/core` 受 `@jest/reporters` 影響，但後者的 `effects` 是空的。
- 依賴來源由 Lockfile 走訪，包含一般、選用與 Peer 依賴，遵守 npm 的巢狀安裝規則，同樣以「已走訪」處理循環。
- npm 不會說明每則公告對應哪一個安裝位置。套件有多個版本時，腳本要求所有位置都列在核准紀錄，寧可誤擋也不漏放。

#### 6.3.4 核准清單

每則公告一筆，以「公告編號＋套件名稱」識別，重複或缺少欄位為無法評估：

| 欄位 | 內容 |
| --- | --- |
| `id`、`package`、`severity` | 公告編號、套件、核准時的等級。等級提高就失效 |
| `instances` | 安裝位置、**完全相同的版本**、允許的直接依賴來源 |
| `reason`、`approval`、`approvedBy`、`approvedOn` | 理由、PM 決策編號、核准人、日期 |
| `expires` | 有效期限 |

**期限：** A-1 為 2027-02-02，當天（台北時間）仍有效，**2027-02-03 00:00 起阻擋**，不提供寬限。延長期限必須有新的 PM 決策。

**A-1 的初始內容：** 6 則公告，由 2 個直接受影響套件影響另外 17 個套件，合計目前的 19 項。

| 套件 | 公告 |
| --- | --- |
| `glob` | GHSA-3g3m-2fjr-6pw4、GHSA-ph72-6qx5-m2gq、GHSA-qxr8-q827-836c、GHSA-w4g8-mp59-hhc3（Low） |
| `minimatch` | GHSA-c859-jr93-m5j4、GHSA-g3hv-75wg-m249 |

| 安裝位置（省略最前面的 `node_modules/`） | 版本 | 直接依賴來源 |
| --- | --- | --- |
| `glob` | 13.0.6 | `@nestjs/cli`、`jest` |
| `test-exclude/node_modules/glob` | 10.5.0 | `jest` |
| `glob/node_modules/minimatch` | 10.2.6 | `@nestjs/cli`、`jest` |
| `test-exclude/node_modules/glob/node_modules/minimatch` | 9.0.9 | `jest` |
| `test-exclude/node_modules/minimatch` | 10.2.6 | `jest` |

**PM 決策（A5-9）：不核准擴大接受範圍。** 從 Lockfile 走訪時，`ts-jest` 也會透過 Peer 依賴到達相同套件，但不得列入清單，因此稽核在套件修復前會被阻擋。須先完成 A.5.S，見[修復方案](../security/GrandmaOK_PhaseA5S_修復方案及測試計畫.md)。

清單中的公告已不存在時不阻擋，但會提示移除。

**Prisma 內嵌的 `effect`（T-04）不在稽核範圍內，漏洞仍然存在。** 摘要每次都會顯示這項提醒；稽核通過不代表已修復。

新公告可能在沒有修改程式時出現，使所有 PR 無法合併。這時應另開 PR 修復，或經 PM 核准後更新清單，不得關閉檢查。

#### 6.3.5 測試案例

施工時以 Node.js 內建測試功能撰寫，獨立統計，不計入 426 項。

| 類別 | 案例 | 預期 |
| --- | --- | --- |
| 正常 | T01 目前的 19 項；T02 沒有漏洞 | PASS |
| 未核准 | T03 總數仍是 19 但公告被替換；T04 新公告；T05 新的 Low 公告 | BLOCKED |
| 版本與範圍 | T06 未核准版本；T07 新的安裝位置；T08 新的依賴來源 | BLOCKED |
| 等級 | T09 等級提高；T10 High；T11 Critical | BLOCKED |
| 期限 | T12 台北 2027-02-02 23:59 | PASS |
| 期限 | T13 台北 2027-02-03 00:00 | BLOCKED |
| 正式依賴 | T14 正式依賴有 Low；T15 已核准套件進入正式依賴路徑 | BLOCKED |
| 間接依賴 | T16 多層間接依賴 | PASS |
| 循環依賴 | T17 循環中可追溯到公告 | PASS |
| 循環依賴 | T18 循環中沒有公告 | UNEVALUABLE |
| 未知資訊 | T19 指向不存在的套件；T20 沒有公告編號；T21 未知等級；T22 Lockfile 找不到位置 | UNEVALUABLE |
| 網路與解析 | T23 網路失敗；T24 JSON 無法解析；T25 只有正式稽核失敗 | UNEVALUABLE |
| 資料矛盾 | T26 結束代碼不符；T27 總數不符；T28 完整稽核略過開發依賴 | UNEVALUABLE |
| 核准清單 | T29 缺少核准紀錄；T30 重複項目 | UNEVALUABLE |
| 核准清單 | T31 公告已修復 | PASS，並提示移除 |

為了確認規則可行，已用拋棄式原型搭配目前的真實稽核資料執行，**31 個案例都符合預期**。T23 使用 npm 連線失敗時的實際輸出。原型不在 Repository，正式腳本在 A.5.1 施工並重新測試。**原型後來發現兩項缺陷，見第 6.8 節，不得直接作為正式腳本。**

### 6.4 PR 合併條件

1. `ci-required` 在**最新 PR Head** 通過。舊 Commit 的結果不採計。
2. PR 分支包含最新的 main。main 有新的合併時，必須更新分支並重跑 CI。
3. CI 摘要記錄的 PR Head 與合併基準，分別等於目前的 PR Head 與 main。合併前由執行人再次核對，並在合併時指定 Head SHA。
4. 所有 Review 對話都已解決。
5. Reviewer 核准的 Commit SHA 與 PR Head 相同，並有 PM 的合併授權。**這一項仍由人工確認。**
6. 修改 Workflow、檢查腳本、測試基準或稽核接受清單時，Reviewer 必須逐行審查，並在審查結論中列出這些檔案。
7. 不允許直接推送、強制推送或刪除 main。

**GitHub 核准人數維持 0，但人工 Reviewer 審查不得省略。** 目前的 Reviewer（ChatGPT）不在 GitHub 上送出核准，PR 又由您的帳號建立，而 GitHub 不允許作者核准自己的 PR，設定後將無法合併。日後有第二位成員時再提高。

### 6.5 突變測試結果分類（CR-026）

舊腳本只看結束代碼，不是 0 就算偵測到。編譯失敗、找不到測試或逾時也會被算成成功，因此改用 Jest 的 JSON 結果判定：

| 分類 | 條件 | 是否算偵測到 |
| --- | --- | --- |
| **Assertion Failed** | 預期的測試確實執行並失敗，失敗原因與登記的內容相符 | **是** |
| **Timeout** | 超過時限，沒有產生結果 | **否。** 必須另有專項驗證 |
| **Infrastructure Error** | 資料庫、Docker、套件下載、程序異常，或沒有 JSON | 否，整次執行失敗 |
| **Survived** | 預期的測試全部通過 | 否，表示保護不足 |
| **Invalid Mutation** | 找不到或找到多個修改位置、編譯失敗、沒有執行任何測試 | 否，必須更新突變 |

執行規則：

1. 先在未修改的副本執行相同測試，必須全部通過，否則整次為 Infrastructure Error。
2. 每項突變登記**預期失敗的測試名稱**與失敗原因。失敗的是其他測試時，不算偵測到。
3. 每項 E2E 突變前後都確認測試資料庫身分與連線，避免把環境問題當成偵測結果。
4. 逾時的時限至少為正常執行時間的 10 倍。逾時後終止整個程序群組，並保留輸出。
5. 驗收條件是 54 項都有有效證據。Survived、Invalid Mutation、Infrastructure Error 必須是 0，Timeout 只允許已登記且專項驗證通過的項目。

**以新規則重新分類目前的 54 項：**

| 結果 | 項數 | 說明 |
| --- | --- | --- |
| 測試失敗：`expect` 斷言 | 49 | 其中 1 項是 `rejects` 斷言，Jest 沒有提供結構化的比對結果 |
| 測試失敗：突變引發的例外 | 4 | 見下表 |
| Timeout | 1 | CR-010 逾時後不離開佇列 |
| Infrastructure Error、Survived、Invalid | 0 | — |

「53 項為測試明確失敗」的結論成立，但其中 4 項不是由斷言失敗，而是測試執行中拋出例外：

| 突變 | 失敗原因 |
| --- | --- |
| E6/E12 三項寫入不使用 Transaction | 測試讀取不存在的錯誤物件，TypeError |
| CR-010 忽略客戶端斷線 | 測試等待的狀態沒有發生 |
| CR-011 移除兩層保護 | 測試讀取不存在的錯誤內容，TypeError |
| R3 Transaction 內斷線就復原 | 突變拋出 RequestCancelledError |

這 4 項歸在 Assertion Failed，但以子類別「例外」分開統計，並且必須符合登記的測試名稱與錯誤內容。未登記的例外一律不算偵測到。

#### CR-010 專項驗證

**原因：** 突變讓已開始的工作留在等候清單。工作結束時會再次啟動同一項工作，形成不會停止的 Promise 迴圈。Jest 的計時器因此沒有機會執行，只能由外部終止程序。

單獨執行 12 個 `HashQueue` 測試時，**5 個會立即以斷言失敗**，4 個卡住，3 個不受影響。整個檔案一起執行時遇到卡住的測試，才被判定為逾時。因此採用兩項可重現的驗證，**不需要修改業務或測試程式**：

| 驗證 | 原版 | 突變後 |
| --- | --- | --- |
| A. 只執行「CR-010 should time out a waiting task and never start it」 | 通過 | 斷言失敗：執行中與等候數預期 `[2, 0]`，實際 `[2, 1]` |
| B. 獨立程序探針，限制最多觀察 5,000 次 | 工作啟動 1 次，結束後等候 0 | 工作啟動超過 5,000 次，結束後仍等候 1 |

A 與 B 都符合時，這個突變才算有效偵測，不再依賴逾時。兩項都已在拋棄式副本重現。

### 6.6 E2E 的 MaxListenersExceededWarning（CR-026）

**現況：** 每次執行固定出現 6 行，341 項測試仍全部通過。以 `--trace-warnings` 取得完整來源，**全部來自測試程式** `backend/test/bootstrap.e2e-spec.ts` 第 156 行的 `waitForStart()`，不是後端程式。

**原因：** 等待後端啟動時，每收到一段輸出就重新等待一次 `exit` 事件，舊的監聽器沒有移除。輸出超過 10 段就觸發警告。3 個測試各產生 `exit` 與 `error` 兩行。監聽器屬於測試啟動的子程序，程序結束後即釋放。

| 要求 | 做法 |
| --- | --- |
| 保留證據 | E2E 步驟設定 `--trace-warnings`，保存完整日誌與呼叫位置 |
| 穩定度驗收 | 5 次執行都統計警告數與來源。出現其他來源就不通過，必須調查 |
| 不得隱藏 | 不提高監聽器上限、不使用 `--no-warnings`、不從日誌過濾 |
| 修正 | 必須修改測試程式，**CR-027 已核准**，在 A.5.1 合併後以獨立 PR 施工，見施工計畫第 7 節。在此之前不修改 |

### 6.7 失敗證據

| 證據 | 保存條件 | 期限 |
| --- | --- | --- |
| 各步驟日誌、Jest JSON、測試名稱清單 | 每次執行，包含失敗 | 30 天 |
| PostgreSQL 容器日誌、版本與映像摘要 | 只在 `database` 失敗時 | 30 天 |
| `npm audit` JSON 與門檻判定 | 每次執行 | 30 天 |
| 工作摘要（測試數、稽核結果、Commit SHA） | 每次顯示在執行頁面 | 依 GitHub 設定 |

- 上傳時只列出明確的檔案，不上傳整個目錄，並先確認內容不含測試資料庫密碼。
- **公開 Repository 的日誌與證據可能被外部人員看到**，不得包含真實個資或憑證。目前測試只使用假資料。
- 階段驗收的證據會超過保存期限，須另外下載並放入審查資料。
- 測試失敗後不自動重試。重新執行前先保留第一次的日誌，間歇性失敗必須建立 CR 追蹤。

### 6.8 A.5.1 施工補充要求（V1.2）

#### CR-024 稽核判定

實測確認，**不能用依賴數量證明已稽核開發依賴**。以下三種情況都略過開發依賴並回報 0 項，但 `metadata.dependencies.dev` 仍然是 596：

| 情況 | 預設參數 | 加入設計的參數 |
| --- | --- | --- |
| `.npmrc` 設定 `omit=dev` | 0 項，成功 | 19 項 |
| 環境變數 `NPM_CONFIG_OMIT=dev` | 0 項，成功 | 19 項 |
| `NODE_ENV=production` | 0 項，成功 | 19 項 |

因此改為三項證據，全部符合才算有效：

1. **實際參數：** 由 `check-audit.mjs` 自己執行 npm，參數固定寫在程式內，並把實際參數寫入紀錄。不接受外部傳入的稽核結果。
2. **有效設定：** 以相同參數執行 `npm config list --json`，確認 `omit` 為空、`include` 包含 `dev`、`optional`、`peer`，`audit-level` 為 `info`，Registry 為官方位址。
3. **漏洞樣本：** 以相同參數稽核一份固定的測試用 Lockfile，其中只有開發依賴含已知漏洞。**沒有找到該漏洞就是無法評估。** 套件修復後正常結果會是 0 項，只有樣本能區分「沒有漏洞」與「沒有檢查」。樣本只供稽核，不安裝。試驗以 `glob` 13.0.6 作為樣本：略過開發依賴時為 0 項，加入固定參數後能找到漏洞。

原型的兩項缺陷，正式腳本必須修正：

- 不存在的日期處理錯誤。`2027-13-01` 會變成**永不過期**，`2027-02-30` 會被當成 3 月 2 日。
- 只以 `metadata.dependencies.dev` 判斷是否略過開發依賴。T28 改用上述三項證據。

新增測試案例：

| 案例 | 預期 |
| --- | --- |
| T32 不存在的日期：`2027-13-01`、`2027-02-30`、`2027-00-10` | UNEVALUABLE |
| T33 格式錯誤、空白或不是文字的日期 | UNEVALUABLE |
| T34 接受清單、公告或受影響套件出現未知等級 | UNEVALUABLE |
| T35 接受清單逐一缺少每個必要欄位 | 每一種都是 UNEVALUABLE |
| T36 以 `.npmrc`、環境變數與 `NODE_ENV=production` 實際略過開發依賴 | 仍能找到漏洞樣本 |
| T37 移除固定參數，使開發依賴真的被略過 | UNEVALUABLE |
| T38 有效設定不符 | UNEVALUABLE |
| T39 受影響套件可由 `ts-jest` 到達，而清單沒有列出這個來源 | BLOCKED |

T01 改用固定的測試資料與測試用清單，不再依賴當時的實際警示。正式腳本須獨立撰寫、審查及測試。A.5.S 修復合併後，接受清單預計為空白；修復完成前仍只有 `jest` 與 `@nestjs/cli` 兩個來源。

#### CR-025 彙總工作的權限

V1.1 同時寫了「`ci-required` 權限為空、不取出程式碼」與「執行 `check-required.mjs`」，兩者無法同時成立。統一為：

| 項目 | 設計 |
| --- | --- |
| 權限 | 只有 `contents: read`，與其他三個工作相同，沒有寫入權限。這是取出腳本的最低需求 |
| 取出內容 | 只取出 `.github/scripts`，固定為 `github.sha`，`persist-credentials: false` |
| 執行 | 不安裝套件，不執行 `backend` 內的程式。只用環境變數傳入 `needs` 的結果與 Commit |
| 判定邏輯 | 全部在 `check-required.mjs`。自動測試與彙總工作使用**同一個檔案、同一個進入點**，Workflow 內不另寫判定條件 |
| 腳本遺失或執行錯誤 | 結束代碼不是 0，`ci-required` 失敗 |

限制：PR 可以同時修改判定腳本。因此仍依第 6.4 節，由 Reviewer 逐行審查 `.github/`。

#### CR-026 突變證據

- 保留五種分類與「例外」子類別，原始 Jest JSON 一併保存。
- CR-010 專項驗證 A、B 每次與突變測試一起執行，兩項都符合才算有效。
- 環境異常使整次執行失敗。**逾時在專項驗證通過前一律列為未確認，不計入成功偵測。**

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
| PR 同時修改程式與 CI 門檻，或新增同名的 `ci-required` | 中 | Reviewer 逐行審查 `.github/`、基準、接受清單與工作名稱 |
| `.npmrc` 改變稽核範圍而假性通過 | 中 | 明確指定稽核參數，並檢查依賴數與結束代碼 |
| Repository 擁有者可以修改 Ruleset | 中 | 緊急解除程序、前後設定比對與事後審查 |
| 稽核到期或出現新公告，阻擋全部 PR | 中 | 每月評估、第 6.3.4 節的處理方式 |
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
