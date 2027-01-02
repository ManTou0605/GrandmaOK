# CR-022、CR-023 補強報告

| 項目 | 內容 |
| --- | --- |
| 日期 | 2027-01-02 |
| 審查對象 | PR #25，Commit `1fd490e5a141872c79c4804f041f887d31454891` |
| 結果 | 兩項都已補強，等待 Reviewer 最終審查 |
| 修改範圍 | 只有文件與 ER Diagram。程式、Schema、Migration、套件及設定都沒有異動 |

## 1. CR-022 維護文件

原文件允許對「全新的空白資料庫」執行 `npx prisma migrate deploy`。這個指令會使用開發資料庫的連線，與 PM 的授權範圍不符，因此已移除。

| 要求 | 修正 | 位置 |
| --- | --- | --- |
| 區分三種資料庫的授權 | 測試已核准；開發與正式尚未核准，且須分別核准 | 維護文件 4.1、`backend/README.md` 第 4 步 |
| 未核准不得執行 | 空白的開發資料庫也必須核准；列出禁止的指令 | 維護文件 4.1 |
| 啟用註冊前的確認 | 依序確認核准、已套用、唯讀檢查三項；不符合就保持關閉 | 維護文件 4.3、6.2，`backend/README.md` 會員註冊 API |
| 不實際執行 | 沒有對開發或正式資料庫執行 Migration，也沒有連線 | 日誌 39 |

唯讀檢查的查詢已在測試資料庫驗證（日誌 37）。Windows PowerShell 尚未驗收。

## 2. CR-023 ER Diagram 驗證

### 2.1 方法

比對四個來源，所有項目的**差異都是 0**（日誌 32）：

1. ER Diagram V1.2：ER02 圖面、ER08，以及這次新增的 **ER09 主鍵與外鍵對照**。
2. Repository 的 3 個 Migration SQL。
3. 由 Prisma Schema 離線產生的 SQL。
4. 測試資料庫的系統目錄。

| 項目 | ER | Migration | Prisma Schema | 測試資料庫 |
| --- | --- | --- | --- | --- |
| 主鍵（欄位與順序） | 11 | 11 | 11 | 11 |
| UNIQUE | 2 | 2 | 2 | 2 |
| Partial Unique Index | 1 | 1 | 1 | 1 |
| 外鍵（欄位與規則） | 16 | 16 | 16 | 16 |
| CHECK | 6 | 6 | 無法表達 | 6 |
| 查詢索引 | 13 | 13 | 13 | 13 |

- ER08 以中文描述 CHECK 與部分索引的條件，因此程式只比對名稱。條件內容由人工核對，並以第 2.7 節的實際測試佐證。
- Migration 的 CHECK 與部分索引，先由同一個 PostgreSQL 轉成標準寫法，再與資料庫比對完整內容。

**Migration 檔案與測試資料庫的套用紀錄相同（SHA-256）：**

| Migration | SHA-256 |
| --- | --- |
| `20261219121823_init_identity_and_rbac` | `3de3373a97ea5f4bcd29653a956c2e81ff07c96692557705dccc3efbe1100da7` |
| `20261219124031_add_identity_constraints_and_roles` | `84841fa1c304a3f1d21b6471220ae77227ff76b407e63fc078f813236bcaae06` |
| `20270101155358_add_member_account_normalization_check` | `4517923020adeb0ddd86ece75743a84421ccc1dc8a4d3513bb9cc8b6e4cbd034` |

### 2.2 外鍵欄位對照與 ON DELETE、ON UPDATE

16 個外鍵都已驗證（validated），且不可延後檢查。

| # | 來源 | 目標 | 可為 NULL | ON DELETE | ON UPDATE | 名稱 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `audit_logs.actor_id` | `members.member_id` | 否 | RESTRICT | CASCADE | `audit_logs_actor_id_fkey` |
| 2 | `audit_logs.application_id` | `role_applications.application_id` | 可 | RESTRICT | CASCADE | `audit_logs_application_id_fkey` |
| 3 | `audit_logs.grant_id` | `role_grants.grant_id` | 可 | RESTRICT | CASCADE | `audit_logs_grant_id_fkey` |
| 4 | `club_application_details.application_id` | `role_applications.application_id` | 否 | RESTRICT | CASCADE | `club_application_details_application_id_fkey` |
| 5 | `club_application_details.club_id` | `clubs.club_id` | 可 | RESTRICT | CASCADE | `club_application_details_club_id_fkey` |
| 6 | `club_grants.club_id` | `clubs.club_id` | 否 | RESTRICT | CASCADE | `club_grants_club_id_fkey` |
| 7 | `club_grants.grant_id` | `role_grants.grant_id` | 否 | RESTRICT | CASCADE | `club_grants_grant_id_fkey` |
| 8 | `role_applications.member_id` | `members.member_id` | 否 | RESTRICT | CASCADE | `role_applications_member_id_fkey` |
| 9 | `role_applications.reviewed_by` | `members.member_id` | 可 | RESTRICT | CASCADE | `role_applications_reviewed_by_fkey` |
| 10 | `role_applications.role_id` | `roles.role_id` | 否 | RESTRICT | CASCADE | `role_applications_role_id_fkey` |
| 11 | `role_grants.member_id` | `members.member_id` | 否 | RESTRICT | CASCADE | `role_grants_member_id_fkey` |
| 12 | `role_grants.role_id` | `roles.role_id` | 否 | RESTRICT | CASCADE | `role_grants_role_id_fkey` |
| 13 | `venue_application_details.application_id` | `role_applications.application_id` | 否 | RESTRICT | CASCADE | `venue_application_details_application_id_fkey` |
| 14 | `venue_application_details.venue_id` | `venues.venue_id` | 可 | RESTRICT | CASCADE | `venue_application_details_venue_id_fkey` |
| 15 | `venue_grants.grant_id` | `role_grants.grant_id` | 否 | RESTRICT | CASCADE | `venue_grants_grant_id_fkey` |
| 16 | `venue_grants.venue_id` | `venues.venue_id` | 否 | RESTRICT | CASCADE | `venue_grants_venue_id_fkey` |

### 2.3 主鍵與複合主鍵

| 資料表 | 欄位（依順序） | 類型 | 名稱 |
| --- | --- | --- | --- |
| `audit_logs` | `log_id` | 單一主鍵 | `audit_logs_pkey` |
| `club_application_details` | `application_id` | 單一主鍵 | `club_application_details_pkey` |
| `club_grants` | `grant_id, club_id` | **複合主鍵** | `club_grants_pkey` |
| `clubs` | `club_id` | 單一主鍵 | `clubs_pkey` |
| `members` | `member_id` | 單一主鍵 | `members_pkey` |
| `role_applications` | `application_id` | 單一主鍵 | `role_applications_pkey` |
| `role_grants` | `grant_id` | 單一主鍵 | `role_grants_pkey` |
| `roles` | `role_id` | 單一主鍵 | `roles_pkey` |
| `venue_application_details` | `application_id` | 單一主鍵 | `venue_application_details_pkey` |
| `venue_grants` | `grant_id, venue_id` | **複合主鍵** | `venue_grants_pkey` |
| `venues` | `venue_id` | 單一主鍵 | `venues_pkey` |

### 2.4 UNIQUE 與 Partial Unique Index

| 資料表 | 名稱 | 欄位 | 條件 |
| --- | --- | --- | --- |
| `members` | `members_account_key` | `account` | 無 |
| `roles` | `roles_code_key` | `code` | 無 |
| `role_grants` | `role_grants_active_member_role_uq` | `member_id, role_id` | `WHERE ((status)::text = 'ACTIVE'::text)` |

### 2.5 CHECK 完整定義

以下是測試資料庫回傳的定義，全部已驗證（validated）：

**`members`：`members_account_normalized_ck`**

```sql
CHECK (((((account)::text COLLATE "C") ~ '^[!-~]+$'::text) AND ((account)::text = lower(((account)::text COLLATE "C")))))
```

**`members`：`members_status_ck`**

```sql
CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'DISABLED'::character varying])::text[])))
```

**`role_applications`：`role_applications_review_ck`**

```sql
CHECK (((((status)::text = 'PENDING'::text) AND (reviewed_at IS NULL) AND (reviewed_by IS NULL) AND (rejection_reason IS NULL)) OR (((status)::text = 'APPROVED'::text) AND (reviewed_at IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (rejection_reason IS NULL)) OR (((status)::text = 'REJECTED'::text) AND (reviewed_at IS NOT NULL) AND (reviewed_by IS NOT NULL) AND (rejection_reason IS NOT NULL) AND (btrim(rejection_reason) <> ''::text))))
```

**`role_applications`：`role_applications_review_time_ck`**

```sql
CHECK (((reviewed_at IS NULL) OR (reviewed_at >= submitted_at)))
```

**`role_applications`：`role_applications_type_ck`**

```sql
CHECK (((application_type)::text = ANY ((ARRAY['CREATE_NEW'::character varying, 'MANAGE_EXISTING'::character varying])::text[])))
```

**`role_grants`：`role_grants_status_revocation_ck`**

```sql
CHECK (((((status)::text = 'ACTIVE'::text) AND (revoked_at IS NULL)) OR (((status)::text = 'REVOKED'::text) AND (revoked_at IS NOT NULL) AND (revoked_at >= granted_at))))
```

### 2.6 ER02 圖面

圖面上的 13 個 PK 標記、2 個 UQ 標記、16 個 FK 標記，以及 16 條關聯線的來源、目標與基數，都與測試資料庫相同。

### 2.7 實際觸發約束

在測試資料庫的單一交易內執行 102 項測試，**全部符合預期**，最後復原，測試前後資料筆數相同（日誌 33、38）：

| 類別 | 項數 | 驗證內容 |
| --- | --- | --- |
| 外鍵 | 48 | 每個外鍵 3 項：刪除被參照的資料會被拒絕、更新父主鍵會連動、參照不存在的資料會被拒絕 |
| 主鍵與唯一索引 | 19 | 11 個主鍵、2 個 UNIQUE，以及部分唯一索引的有效與撤銷組合 |
| CHECK | 35 | 6 個 CHECK 的合法與不合法資料 |

### 2.8 確認比對方法有效

逐一改壞 ER 或 Migration 的暫存副本，共 14 種，例如對調複合主鍵順序、將 `>=` 改成 `>`。**14 種全部被偵測到**（日誌 34）。

### 2.9 ER Diagram 的修改

ER V1.2 新增 ER09，原本的版本紀錄頁改為 ER10。ER08 的外鍵規則加上「逐項對照見 ER09」。PM 提供的 V1.1 原有 178 個圖形元素，176 個完全相同，2 個只在備註最後加上說明；沒有刪除、移動或改變樣式（日誌 35）。

## 3. 未異動確認

與 main `efd3d07` 比較，`backend/` 只有 `README.md` 不同。程式、測試、Prisma Schema、Migration、套件、Lockfile、Compose 與設定檔都沒有異動（日誌 40）。因此沒有重跑 780 項回歸測試。

CR-011 正式環境註冊封鎖與 Swagger 關閉都維持不變。

## 4. 仍未完成

CR-021、Windows 驗收、Prisma Studio、`npm audit signatures`、GitHub CI、Node.js 24 LTS 與剩餘套件風險都尚未完成，保留在《已知限制及風險清單》。CR-001～CR-004、CR-006、CR-007 的原始資料仍待補充。
