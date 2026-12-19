-- Append to the END of the generated migration.sql BEFORE applying it.
-- Do not run this file independently or append twice.

ALTER TABLE "members"
  ADD CONSTRAINT "members_status_ck"
  CHECK ("status" IN ('ACTIVE', 'DISABLED'));

ALTER TABLE "role_grants"
  ADD CONSTRAINT "role_grants_status_revocation_ck"
  CHECK (
    ("status" = 'ACTIVE' AND "revoked_at" IS NULL)
    OR ("status" = 'REVOKED' AND "revoked_at" IS NOT NULL AND "revoked_at" >= "granted_at")
  );

ALTER TABLE "role_applications"
  ADD CONSTRAINT "role_applications_type_ck"
  CHECK ("application_type" IN ('CREATE_NEW', 'MANAGE_EXISTING')),
  ADD CONSTRAINT "role_applications_review_ck"
  CHECK (
    ("status" = 'PENDING' AND "reviewed_at" IS NULL AND "reviewed_by" IS NULL AND "rejection_reason" IS NULL)
    OR ("status" = 'APPROVED' AND "reviewed_at" IS NOT NULL AND "reviewed_by" IS NOT NULL AND "rejection_reason" IS NULL)
    OR ("status" = 'REJECTED' AND "reviewed_at" IS NOT NULL AND "reviewed_by" IS NOT NULL AND "rejection_reason" IS NOT NULL AND btrim("rejection_reason") <> '')
  ),
  ADD CONSTRAINT "role_applications_review_time_ck"
  CHECK ("reviewed_at" IS NULL OR "reviewed_at" >= "submitted_at");

-- Static reference roles, not user accounts or grants.
INSERT INTO "roles" ("code")
VALUES ('PLAYER'), ('ORGANIZER'), ('VENUE_MANAGER'), ('ADMIN')
ON CONFLICT ("code") DO NOTHING;

-- Cross-table invariants still require transaction-level logic:
-- application detail exclusivity and role/type match; create vs manage detail shape;
-- matching grant scope; authorization, audit and atomic approval.
