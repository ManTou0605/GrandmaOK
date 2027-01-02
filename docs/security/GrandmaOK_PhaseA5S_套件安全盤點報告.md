# GrandmaOK Phase A.5.S 套件安全現況盤點報告

日期：2027-01-02　｜　對應 main：`774642199a4846344c92d9ac19acefaa21e78222`　｜　狀態：**等待審查。沒有修改任何套件**

修復方法見[修復方案及測試計畫](GrandmaOK_PhaseA5S_修復方案及測試計畫.md)。

## 1. 結論

- 完整依賴有 **19 項 Moderate，6 則公告**，與上次盤點完全相同。High、Critical 為 0，正式依賴為 0。
- 漏洞只存在於 `glob` 與 `minimatch`，由 `jest` 與 `@nestjs/cli` 帶入，**只用於開發與測試**。
- **目前沒有官方版本組合可以在維持 Jest 30 與 NestJS CLI 的情況下完全修復。**
- `ts-jest` 沒有自己的漏洞。它透過 Peer Dependency 使用同一份 `jest`，修好 `jest` 後就不需要列入 A-1。

## 2. 稽核結果

| 稽核 | 結果 | 結束代碼 |
| --- | --- | --- |
| 完整依賴（一般、開發、選用、Peer） | Moderate 19，其他等級 0 | 1 |
| 正式依賴 | 0 | 0 |

| 分類 | 數量 | 套件 |
| --- | --- | --- |
| 直接公告 | 2 | `glob`、`minimatch` |
| 間接受影響 | 17 | `jest`、`jest-cli`、`jest-config`、`jest-circus`、`jest-runner`、`jest-runtime`、`jest-snapshot`、`jest-resolve-dependencies`、`@jest/core`、`@jest/expect`、`@jest/globals`、`@jest/reporters`、`@jest/transform`、`babel-jest`、`babel-plugin-istanbul`、`test-exclude`、`@nestjs/cli` |

## 3. 漏洞公告

| 公告 | 套件與受影響版本 | 等級 | 問題 | 修復版本 |
| --- | --- | --- | --- | --- |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | glob `>=9.0.0 <13.0.7` | Moderate | 取消後仍繼續走訪檔案 | 13.0.7 |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | glob `>=13.0.5 <=14.0.5` | Moderate | `ignore` 沒有展開數量上限 | 高於 14.0.5 |
| [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq) | glob `>=10.4.0 <=15.0.4` | Moderate | 目錄名稱未跳脫，忽略規則可能錯誤 | 高於 15.0.4 |
| [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3) | glob `>=9.2.0 <15.0.14` | Low | 固定路徑可繞過子目錄忽略規則 | 15.0.14 |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | minimatch `>=7.0.0 <11.0.1` | Moderate | 特定樣式造成阻斷服務 | 11.0.1 |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | minimatch `>=7.4.0 <=11.0.7` | Moderate | `escape()` 結果與原文不符 | 高於 11.0.7 |

**只修到上表版本仍不夠。** minimatch 11 的早期版本另有 5 則公告，目前沒有安裝到受影響版本，但會影響修復版本的選擇：

| 公告 | 受影響版本 | 等級 |
| --- | --- | --- |
| GHSA-2mvf-44v5-7m6v | `>=11.0.6 <=11.0.10` | Low |
| GHSA-49wm-jrhm-7jr8 | `>=11.0.3 <=11.0.11` | Low |
| GHSA-x3pc-7mcg-p4r2 | `>=11.0.8 <11.0.14` | Moderate |
| GHSA-69rp-mmxg-f33g | `>=11.0.0 <=11.0.22` | Moderate |
| GHSA-p9q2-3w37-w9wr | `>=11.0.0 <11.0.25` | Moderate |

因此同時避開全部公告的最低版本是 **glob 15.0.14** 與 **minimatch 11.0.25**。

**2027-01-02 更新（CR-028）：** 另有三則維護者發布、尚未經 GitHub 審查的公告，npm 稽核看不到：

| 公告 | 受影響版本 | 等級 | 修復版本 |
| --- | --- | --- | --- |
| GHSA-j45f-28x4-x885 | minimatch `>=11.0.0 <=11.0.30` | Low | 11.0.31 |
| GHSA-58cg-cf7x-xrp8 | minimatch `>=11.0.0 <=11.0.31` | Moderate | 11.0.33 |
| GHSA-c239-qjhw-c3qg | glob `>=10.4.0 <=15.0.19` | Low | 15.0.20 |

最低安全版本因此更新為 **glob 15.0.20**、**minimatch 11.0.33**。核准的 minimatch 11.0.33 不受影響；glob 15.0.14 受最後一則影響，見 PR #28 施工報告第 10.1 節與 A5S-4。

公告內容取自 npm 官方稽核資料。GitHub 公告網頁這次無法讀取，施工前應再核對一次。「高於」表示由受影響範圍推得，不是公告明列的修復版本。

## 4. 依賴樹與實際版本

| 套件 | 版本 | 關係 |
| --- | --- | --- |
| `jest` | 30.5.2，已是最新正式版 | 直接，開發用 |
| `ts-jest` | 29.4.15，最新為 29.4.16 | 直接，開發用 |
| `@nestjs/cli` | 11.0.24，11.x 的最後版本 | 直接，開發用 |
| `glob` | 13.0.6、10.5.0 | 間接 |
| `minimatch` | 10.2.6（兩處）、9.0.9 | 間接 |

```text
@nestjs/cli 11.0.24
└─ glob 13.0.6（固定版本）─ minimatch 10.2.6
jest 30.5.2
├─ @jest/reporters、jest-config、jest-runtime ─ glob 13.0.6（^13.0.6）
└─ @jest/transform ─ babel-plugin-istanbul 8.0.0 ─ test-exclude 7.0.2
   ├─ glob 10.5.0（^10.4.1）─ minimatch 9.0.9
   └─ minimatch 10.2.6（^10.2.2）
ts-jest 29.4.15
└─ Peer：jest ^29 || ^30 → 使用上面同一份 jest 30.5.2
```

- `ts-jest` 自己的 `dependencies` 沒有 `glob` 或 `minimatch`，`npm ls` 也顯示它的 `jest` 是 `deduped`。
- `minimatch` 3.1.5（ESLint）與 11.0.33（typescript-eslint）不在受影響範圍。
- `glob` 與 `minimatch` 都標記為開發用，不會進入正式依賴。

## 5. 官方版本調查

| 套件 | 可用版本 | 能否修復 |
| --- | --- | --- |
| `jest` | 30.5.2 是最新版。**主分支已改用 `glob ^15.0.9`，但尚未發布** | 目前不能 |
| `test-exclude` | 8.0.0 仍使用 glob 13 與 minimatch 10 | 不能 |
| `babel-plugin-istanbul` | 最新正式版 8.0.0 仍使用 test-exclude 7 | 不能 |
| `@nestjs/cli` 11.x | 全部固定使用 glob 11～13 | 不能 |
| `@nestjs/cli` 12.1.0（Major） | 不再使用 glob，改用固定的 minimatch 11.0.10 | 不能，**仍受上述 5 則 minimatch 公告影響** |
| `glob` 13.0.7 | Jest 範圍內的最新版 | 只消除 1 則，其餘仍在 |
| `glob` 15.0.14（2026-12-25）～15.0.21（2027-01-01） | 需要 Node.js 20 或 22 以上 | 可以，但超出 Jest 與 CLI 宣告的範圍 |
| `minimatch` 11.0.33（2026-12-31） | Lockfile 已有此版本 | 可以，但超出 test-exclude 宣告的範圍 |

## 6. Prisma 狀態（只確認，不擴大範圍）

| 項目 | 結果 |
| --- | --- |
| `overrides` | 仍有效：`@prisma/config` 使用 effect 3.22.1，`prisma` 使用 mysql2 3.25.0 |
| Prisma 內嵌的 `effect` | **仍為 3.20.0，漏洞未修復**，位於 `prisma/build/cli.js`。npm 稽核看不到它 |
| 官方版本 | 7.x 最新仍為 7.10.1。8.0.2 已發布，屬於 Major，未評估 |

T-04、T-05 維持未完成。

## 7. 與先前判斷的差異

- 先前認為升級 NestJS CLI 12 可以移除該路徑的漏洞。**這次確認不成立**，它固定使用的 minimatch 11.0.10 已有新公告。
- 更換 Jest 版本後，npm 的警示總數會下降，但漏洞版本仍安裝在內。例如 Jest 30.2.0 從 19 項降為 3～7 項，glob 10.5.0 仍存在。**因此不以警示數量判斷是否修復。**

## 8. 未完成

- `npm audit signatures`（T-02）：驗證主機被雲端網路封鎖，未執行。
- Windows：未測試（T-01）。
- 以上都在雲端 Linux 手動執行，不是 CI 結果。

## 參考資料

- [Jest 主分支 `jest-config`](https://github.com/jestjs/jest/blob/main/packages/jest-config/package.json)、[`jest-reporters`](https://github.com/jestjs/jest/blob/main/packages/jest-reporters/package.json)
- [NestJS CLI 主分支](https://github.com/nestjs/nest-cli/blob/master/package.json)
- [glob 變更紀錄](https://github.com/isaacs/node-glob/blob/main/changelog.md)、[minimatch 變更紀錄](https://github.com/isaacs/minimatch/blob/main/changelog.md)
