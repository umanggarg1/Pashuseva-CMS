-- Phase 35: Admin on/off switches for WhatsApp order confirmation and dispatch messages
-- (Admin → WhatsApp page), stored on the single MessagingState row.
--
-- ADDITIVE ONLY: two new nullable columns. No default, no backfill.
-- NULL means "not set on the page yet": confirmation = on, dispatch = the
-- WHATSAPP_SEND_DISPATCH setting, i.e. exactly today's behaviour.

BEGIN;

ALTER TABLE "MessagingState"
  ADD COLUMN "sendConfirmation" BOOLEAN,
  ADD COLUMN "sendDispatch" BOOLEAN;

COMMIT;
