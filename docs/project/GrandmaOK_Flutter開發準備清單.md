# GrandmaOK Flutter 開發準備清單

日期：2027-01-02　｜　狀態：**規劃。Flutter 專案尚未建立，初始化須另外取得施工授權**

## 1. 開發環境

| 項目 | 需求 | 負責 |
| --- | --- | --- |
| Flutter SDK | 官方穩定版。目前為 3.47 系列，**施工時重新確認版本並固定** | 工程端 |
| Android | Android Studio、Android SDK、JDK。目標 API 等級依 Google Play 施工當時的要求（目前新 App 須以 Android 16，API 36 為目標） | 工程端 |
| iOS | Mac、Xcode 26 以上（App Store Connect 自 2026-04-28 起要求）、CocoaPods。見 [Apple 與 Mac 準備清單](GrandmaOK_Apple開發者帳號與Mac環境準備清單.md) | PM 提供 Mac |
| 實機 | Android 與 iPhone 各至少一台，建議包含高齡使用者常用的大字體設定 | PM |
| 雲端工作環境 | 可執行 Android 建置與測試，**無法建置 iOS** | — |

## 2. 專案初始化（須授權）

| 項目 | 建議 |
| --- | --- |
| 位置 | Repository 內新增 `app/` 目錄，與 `backend/` 並列 |
| 套件識別碼 | 由 PM 決定，例如 `tw.grandmaok.app`。上架後無法更改 |
| 環境 | 開發、測試、內測三種設定，**不包含正式環境的網址或憑證** |
| 第三方套件 | 每個都需要審查，並記錄授權與維護狀態 |
| 靜態分析 | `flutter analyze` 警告 0，沿用後端的零警告標準 |
| 測試 | Unit、Widget、整合測試，數量納入基準 |
| CI | App 的 CI 另案設計，不併入 A.5.1 |

## 3. App 架構

| 項目 | 內容 |
| --- | --- |
| 導覽 | 依 Use Case 的三種角色：球友、球團主辦人、球館管理者 |
| 共用元件 | 按鈕、表單、錯誤提示、載入狀態，依 UI/UX 的 Design System |
| API Client | 依 B.1 確認的 API Contract；統一處理 CR-008 錯誤格式、逾時與 Token 更新 |
| 安全 | Token 存在系統安全儲存區；日誌不記錄密碼、Token 或個資 |
| 高齡友善 | 大字體、高對比、足夠的點擊範圍、明確的錯誤訊息 |

## 4. 開始前需要的決定

| 項目 | 由誰決定 |
| --- | --- |
| 套件識別碼與 App 名稱 | PM |
| Android 內測方式 | PM |
| Design System、Wireframe | UI/UX，PM 核准 |
| API Contract、DTO、錯誤代碼、權限 | B.1 設計審查 |
| 個資告知與使用條款內容 | PM |
