ALTER TABLE "members"
  ADD CONSTRAINT "members_account_normalized_ck"
  CHECK (
    ("account" COLLATE "C") ~ '^[!-~]+$'
    AND "account" = lower("account" COLLATE "C")
  );
