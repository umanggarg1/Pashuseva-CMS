# Phase 35 — WhatsApp on/off buttons for confirmation and dispatch messages

Status: built and tested locally; owner GO 2026-12-18; released in the commit that adds this file.

## Rule
- Admin → WhatsApp has two switches: **Order confirmation** and **Dispatch notification**, each **On / Off**.
- A change takes effect **immediately**, with no Render change or restart.
- **Off:**
  - new messages of that type are recorded as Skipped ("Confirmation messages are switched off" / "Dispatch messages are switched off");
  - messages of that type still waiting to be sent are skipped too;
  - Resend of that type is blocked with a clear reason.
- **Back on:** only new orders or dispatches from that moment get messages. Anything skipped while off is never sent automatically; staff can use Resend on an order.
- `WHATSAPP_ENABLED` in Render stays the **master switch**: when it is false, nothing is sent even if both switches are on.
- **Default** until the switch is first used on the page:
  - confirmation is On;
  - dispatch follows `WHATSAPP_SEND_DISPATCH` (Render, currently `false`).

  So deploying this changes nothing by itself. After the first click, the page's choice wins over the Render setting.
- Confirmation off does not hold back dispatch messages: dispatch only waits for a confirmation that is still being sent.
- Only users with `message:manage` (Admin) can see or use the switches, enforced by the server.
- Every change goes to the audit log (who, when, before → after), and the page shows "Switched on/off <time> by <name>".
- Turning dispatch on: the confirm dialog says whether all checked dispatch templates are Approved, and names any that are not.

## How
- Migration `20261218120000_messaging_type_switches`: two nullable columns on the single `MessagingState` row, `sendConfirmation` and `sendDispatch`. No default, no backfill; NULL = today's behaviour.
- `messagingState.ts`: `typeSwitchesFrom`, `typeSwitchedOn`, `setTypeSwitch` (row locked while changing).
- The switch is checked in three places, all read from the database each time:
  - when the record is created (`message.service.ts` decide);
  - right before sending (`dispatcher.ts` eligibility);
  - in the Resend preview (`resend.service.ts`).
- API: `POST /api/messaging/switches` with body `{ "type": "confirmation" | "dispatch", "on": true | false }` (strict). Status gains `sendConfirmation` and `switches`.
- Frontend: `MessagingSettings.tsx` switch rows with a confirm dialog; `lib/messaging.ts`; `lib/useMessaging.ts`.

## Verification (local)
Scripts, logs and screenshots: `D:\pashuseva\backups\phase35-verification`.
- [x] Backend and frontend type check; lint (one existing warning, unchanged)
- [x] `p35_tests.ts`: 36/36. Covers:
  - the migration and API validation;
  - defaults;
  - on/off for both types, taking effect at once;
  - queued then switched off → skipped; back on → no surprise send;
  - Resend blocking;
  - the Admin choice winning over `WHATSAPP_SEND_DISPATCH`;
  - the `WHATSAPP_ENABLED` master switch;
  - the audit log.
- [x] Earlier dispatch-switch test 18/18 (unchanged behaviour while the page switches are unused)
- [x] Full earlier suite on the new code (test DB `e_prod` now has 34 migrations; the old copy is `e_prod_m33`):
  - B8 51/51, C4 14/14 (after the Windows clock sync; before it, 10 + 3 timing checks failed, as on 12-08);
  - C7 29/29, A6 32/32, Create Order consent 28/28 + 6/6, search 17/17;
  - regression 70/70 (script copy that applies migrations first);
  - C6 41/41, D1 37/37, D2 19/19, D3 35/35, D4 31/31, D5 35/35, D5 concurrency 6/6, D6 68/68, D6b 14/14, D7 37/37 (expected status fields + `sendConfirmation`, `switches`), D8 27/27.
- [x] Playwright `p35_ui_tests.cjs`: 26/26. Covers:
  - the rows, defaults and dialog texts, including the dispatch-template warning;
  - Cancel changing nothing;
  - confirm → page, database and audit;
  - a change by a second Admin shown with their name;
  - 360px phone;
  - permissions: employee and manager without `message:manage` → 403 / no switches; manager with it → switches.
  - 0 non-local requests.

## Release (after GO)
- [x] Fresh production backup `pashuseva-full-2026-12-18_1031IST-prePhase35.dump` (SHA256 8de6c245…e158), restore-tested:
  - 29/29 table counts and the content checks identical;
  - the Phase 35 migration applied cleanly on the restored copy;
  - production then: 33 migrations, 0 failed.
- [ ] Commit only the Phase 35 files; push. Render runs the migration (34 migrations)
- [ ] Admin → WhatsApp: Order confirmation On, Dispatch notification Off, both "Default setting"

## Starting dispatch notifications (after the release, owner's decision)
1. WhatsApp Manager → account …2926 → Message templates: all 10 `ps_order_dispatched_1…5` (English and Hindi) show **Active**, category **Utility**.
2. CRM → Admin → WhatsApp → **Refresh from WhatsApp**: all dispatch templates show APPROVED.
3. Delivery reports reach the CRM (Phase 32 go-live Step 6: a test message moves Sent → Delivered).
4. Dispatch notification → **Switch on** → read the dialog → confirm.
5. Test: dispatch an order for the owner's own number with a tracking number. Check the WhatsApp message: tracking number, India Post link, items, address, totals.
6. Watch Admin → WhatsApp for a day: Needs attention 0.
7. Optional: remove `WHATSAPP_SEND_DISPATCH` from Render later. It only matters while the switch was never used.
