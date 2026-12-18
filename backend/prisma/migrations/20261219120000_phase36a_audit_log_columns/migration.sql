-- Phase 36A: Developer Control Center, order download history (PHASE36_TODO.md).
--
-- ADDITIVE ONLY: eight new nullable columns on "AuditLog" and three new indexes.
-- No default, no backfill. Existing rows keep NULL in the new columns.

BEGIN;

ALTER TABLE "AuditLog"
  ADD COLUMN "module" TEXT,
  ADD COLUMN "recordId" TEXT,
  ADD COLUMN "targetUserId" INTEGER,
  ADD COLUMN "result" TEXT,
  ADD COLUMN "ip" TEXT,
  ADD COLUMN "userAgent" TEXT,
  ADD COLUMN "actorName" TEXT,
  ADD COLUMN "actorRole" TEXT;

CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");
CREATE INDEX "AuditLog_module_createdAt_idx" ON "AuditLog"("module", "createdAt");

COMMIT;
