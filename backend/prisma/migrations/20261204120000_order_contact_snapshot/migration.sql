-- Phase 33: a dispatched/closed order keeps the customer name and phone numbers it had
-- when the customer is later edited.
--
-- ADDITIVE ONLY: two new nullable columns on "Order". No default, no backfill, no index;
-- NULL means "show the customer's current value", i.e. exactly today's behaviour.

BEGIN;

ALTER TABLE "Order"
  ADD COLUMN "contactName" TEXT,
  ADD COLUMN "contactPhones" JSONB;

COMMIT;
