-- Phase 36E: index for the Employee Trash detail history (findAuditAbout), which now
-- searches "targetUserId" instead of inside the JSON meta.userId.
CREATE INDEX "AuditLog_targetUserId_idx" ON "AuditLog"("targetUserId");

-- Fill "targetUserId" on the older Employee / Manager Trash rows from the employee id
-- they already store (meta.userId). Only that one empty column changes; nothing else
-- in these rows, and no other row, is touched.
UPDATE "AuditLog"
SET "targetUserId" = ("meta"->>'userId')::int
WHERE "targetUserId" IS NULL
  AND "module" IS NULL
  AND "action" IN (
    'Deleted Employee', 'Deleted Manager',
    'Restored Employee', 'Restored Manager',
    'Permanently Deleted Employee', 'Permanently Deleted Manager'
  )
  AND jsonb_typeof("meta"->'userId') = 'number';
