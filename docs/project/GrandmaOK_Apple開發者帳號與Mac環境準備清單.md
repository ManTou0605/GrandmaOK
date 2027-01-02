# GrandmaOK Apple 開發者帳號與 Mac 環境準備清單

日期：2027-01-02　｜　負責：**PM**。工程端只提供需求與步驟，不申請帳號、不使用 PM 的帳號、不存取簽章憑證

## 1. Apple 個人開發者帳號（V1-2）

| # | 項目 | 說明 |
| --- | --- | --- |
| 1 | Apple 帳號 | 啟用雙重認證 |
| 2 | 加入 Apple Developer Program | 個人帳號，年費依 Apple 官網。審核時間無法預估，建議立即申請 |
| 3 | 開發者名稱 | 個人帳號在 App Store 顯示本人姓名。日後改為組織帳號需要另外轉移 |
| 4 | App Store Connect | 帳號通過後建立 App 紀錄；套件識別碼須與 Flutter 專案一致 |
| 5 | 協議與稅務 | 免費 App 也須同意協議 |
| 6 | TestFlight 內測人員 | 準備內測人員的 Email |

## 2. Mac 開發環境（V1-3）

| 項目 | 需求 |
| --- | --- |
| Mac | Apple Silicon 較佳，能執行目前版本的 macOS 與 Xcode 26 以上 |
| 儲存空間 | Xcode、模擬器與建置快取，建議至少 100 GB 可用空間 |
| 軟體 | Xcode、Command Line Tools、Flutter SDK、CocoaPods、Git |
| 實機 | 至少一台 iPhone，開啟開發者模式 |

## 3. 建置與簽署

| 項目 | 規則 |
| --- | --- |
| 簽章憑證與描述檔 | 只存在 PM 的 Mac 或 Apple 帳號中。**不得提交到 Repository，不得交給工程端** |
| CI 自動簽署 | 目前不做。日後需要時另案審查，涉及新增 Secret |
| 發布 | 由 PM 操作。工程端不發布 App，也不部署正式環境 |

## 4. 完成後的驗證

PM 在 Mac 上執行以下指令，並提供輸出給工程端確認環境：

```bash
sw_vers
xcodebuild -version
flutter --version
flutter doctor -v
```

## 5. 時程風險

- 帳號審核時間不由我們控制，1/15 前未通過時，改用 Android 內測（見[內部測試衝刺時程](GrandmaOK_V1.0_內部測試衝刺時程.md)第 5 節）。
- 送審時 App 必須提供 App 內刪除帳號、隱私權政策網址與隱私標示，相關功能在 V1.0 範圍內。
