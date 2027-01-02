-- Read-only check for T-15. See section 4.3 of the development guide.
-- Every line must match grandmaok_constraints_expected.txt. ASCII only.
BEGIN TRANSACTION READ ONLY;
SET LOCAL search_path = pg_catalog;
SELECT 'MIGRATION ' || migration_name || ' sha256=' || checksum
FROM public._prisma_migrations
WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
ORDER BY migration_name COLLATE "C";
SELECT 'MIGRATION_UNFINISHED ' || migration_name
FROM public._prisma_migrations
WHERE finished_at IS NULL AND rolled_back_at IS NULL
ORDER BY migration_name COLLATE "C";
SELECT 'CONSTRAINT ' || t.relname || ' ' || c.conname || ' type=' || c.contype::text
  || ' validated=' || c.convalidated::text || ' enforced=' || coalesce(to_jsonb(c) ->> 'conenforced', 'true')
  || ' deferrable=' || c.condeferrable::text
  || ' on_delete=' || c.confdeltype::text || ' on_update=' || c.confupdtype::text
  || ' ' || pg_get_constraintdef(c.oid)
FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
WHERE t.relnamespace = 'public'::regnamespace AND t.relname <> '_prisma_migrations'
  AND c.contype IN ('c', 'f', 'p', 'u')
ORDER BY t.relname COLLATE "C", c.conname COLLATE "C";
SELECT 'INDEX ' || i.relname || ' unique=' || x.indisunique::text || ' valid=' || x.indisvalid::text
  || ' ready=' || x.indisready::text
  || ' predicate=' || coalesce(pg_get_expr(x.indpred, x.indrelid), 'none')
  || ' ' || pg_get_indexdef(x.indexrelid)
FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class t ON t.oid = x.indrelid
WHERE t.relnamespace = 'public'::regnamespace AND t.relname <> '_prisma_migrations'
ORDER BY i.relname COLLATE "C";
SELECT 'FK_TRIGGERS_DISABLED ' || t.relname || ' ' || g.tgname
FROM pg_trigger g JOIN pg_class t ON t.oid = g.tgrelid
WHERE t.relnamespace = 'public'::regnamespace AND g.tgisinternal AND g.tgenabled <> 'O'
ORDER BY t.relname COLLATE "C", g.tgname COLLATE "C";
ROLLBACK;
