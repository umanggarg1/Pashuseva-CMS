# PashuSeva CRM — Project Continuity

The single source of truth for where the project stands. **Update it after every meaningful
milestone and every production deployment.** Each phase's full detail stays in its own
`PHASE<N>_TODO.md`; `phases.md` is the master spec.

Rules for this file:
- Never change the **first production deployment date**.
- Always update the **latest change** and **latest deployment** dates (IST, real time).
- Record only what has evidence: a commit hash, a log line, a production read-only query or the
  owner's confirmation. Mark anything else as "not confirmed".
- Never reset or rewrite message history. The counts below are snapshots with a timestamp.

Status words: Planned · In Development · Built · Locally Tested · Committed · Pushed · Deploying ·
Deployed · Production Verified · Blocked.

---

## A. Project identity

| Item | Value |
|---|---|
| Project | PashuSeva CRM (operated by Akash Enterprises, Kanina, Haryana) |
| Hosting | Backend: Render `pashuseva-cms-1` (runs `prisma migrate deploy` on start). Frontend: Vercel. DB: Neon PostgreSQL 18 |
| **First production deployment (PERMANENT)** | **22 August 2026** (IST). Evidence: git commits that day. `68c281c` 13:01 "harden for deployment", `c63fa4f` 14:33 Vercel config, `cdf5338` 15:09 "…referenced by the deployed app", `e95af48` 22:23 "…in production". The exact go-live time isn't recorded; the owner can confirm it. |
| Latest change | 2026-12-31 15:08 IST: commit `a36c057` (Employee Activity WhatsApp areas) pushed with the owner's approval, together with doc commit `f699409` (36F verified) |
| Latest production deployment | **2026-12-31 ~15:09 IST: Employee Activity WhatsApp areas, commit `a36c057`, no migration** (Vercel; Render restarted 15:09:58). **Production Verified ~15:31 IST** (owner's 7 checks + Download History #459). Before that: ~14:13 IST Phase 36F `ff29330` (with migration; verified 15:06); ~11:15 IST WhatsApp language toggle `b1fae0a` |

## B. Current production state (read-only check 2026-12-18 11:33 IST)

| Item | Value |
|---|---|
| Production commit | `a7e5c76` (Phase 32 Resend change), on `main`; previous `e605cf3` (Phase 35) |
| Migrations | 34 applied, 0 failed; last = `…_messaging_type_switches` |
| Data | Customer 532 · Order 592 · Payment 186 |
| `WHATSAPP_ENABLED` (Render) | true (master switch) |
| WhatsApp go-live (`goLiveAt`) | **2026-12-14 22:04:31 IST**, set once, never moves |
| Order confirmation (Admin switch) | **ON**: set in Admin 2026-12-18 10:40 IST (switched off and back on, audited) |
| Dispatch notification (Admin switch) | **ON**: set in Admin 2026-12-18 10:41 IST. The DB value wins over Render `WHATSAPP_SEND_DISPATCH` (still false there, no effect) |
| Paused | No |
| Customer consent (not in Trash) | YES 31 · NO 461 |
| Meta | WABA 100380989632926, phone number ID 102059609462045, app "Pashuseva" (published), system-user token "CRM App" (never expires). Templates for confirmation + dispatch are approved/Active (owner, 2026-12-14 and 2026-12-18) |
| Languages | As frozen in `PHASE32_TODO.md` §4.3 |
| Webhook | `https://pashuseva-cms-1.onrender.com/api/webhooks/whatsapp`, field `messages`, WABA subscribed to the app (`subscribed_apps` checked 2026-12-18) |
| Privacy policy | `/privacy-policy` live (Phase 34) |

## C. WhatsApp message history (snapshot 2026-12-18 11:33 IST, read-only)

Total outbound records: **144**.

| Type | Trigger | Status | Count |
|---|---|---|---|
| Order confirmation | automatic | DELIVERED | 1 |
| Order confirmation | automatic | SENT (accepted by Meta) | 18 |
| Order confirmation | automatic | SKIPPED | 54 |
| Order confirmation | **Resend** (staff) | SENT | 1 (msg #127, 2026-12-14 22:37 IST) |
| Dispatch notification | automatic | SKIPPED | 70 |

- Totals: Sent (Meta accepted) 19 + Delivered 1 = **20 accepted by Meta** · Read **0** · Failed **0** ·
  Skipped **124** · Waiting (queued/retry) **0**.
- Skip reasons: "WhatsApp disabled" 123;
  "Order created before WhatsApp go-live" 1 (msg #144, dispatch, 2026-12-18 11:23 IST).
- First message accepted by Meta: 2026-12-14 22:07 IST. Latest: 2026-12-18 08:20 IST.
- No dispatch notification has been sent yet (switched on at 10:41 today; none dispatched since
  then for an eligible order).
- **Delivery reports:** before 2026-12-18 every Meta webhook was rejected ("invalid or missing
  signature") because Render had the wrong App secret. The owner saved the real 32-character secret;
  live 11:19 IST. Since then **3 status events** have been received; msg #143 was marked **delivered at
  11:20:52 IST**. Reports therefore now reach the CRM. Messages sent before the fix stay "Sent"
  (Meta doesn't resend old reports). The owner can do a final check: a new test order should go
  Sent → Delivered → Read.

**Rule for old orders (Phase 32 change, owner 2026-12-18, **live since ~11:43 IST, `a7e5c76`**):** for orders created before go-live,
automatic messages stay blocked. A staff **Resend** (a deliberate click) is allowed when every
safeguard passes: consent YES, a valid WhatsApp number, permission, not cancelled/Trash, dispatched
(for dispatch), the type switch on, cooldown/in-progress checks.

## D. Development progress

| Phase | Scope | Status | Commit |
|---|---|---|---|
| 1–31 | Core CRM (see each `PHASE*_TODO.md`) | Deployed | various |
| 32 | WhatsApp confirmation + dispatch messages | **Production Verified** (go-live 2026-12-14) | `9b71b56` last code commit, plus earlier |
| 33 | Customer edits reach undispatched orders | Deployed | `d1bed20` |
| 34 | Public privacy policy page | Deployed | `47e18fe` |
| 35 | Admin on/off switches for confirmation / dispatch | **Production Verified** 2026-12-18 | `e605cf3` |
| 32 (change) | Staff Resend for pre-go-live orders | **Production Verified** 2026-12-18: real Resend msg #145 (dispatch, order created 14 Dec 09:52 IST, before go-live) → DELIVERED (owner + read-only check) | `a7e5c76` |
| 36A | Developer section + order download history (Admin only) | **Production Verified** 2026-12-18 15:24 IST: owner's real Excel download (row #345: 517 rows, ₹7,00,120, all filters) shown in Developer. Stored IP = left-most X-Forwarded-For (client, then Vercel/AWS, then Render/Cloudflare); **owner confirmed it matches their own IP** | `463580a` |
| 36B | Reports CSV + parcel summary PDF download history | **Production Verified** 2026-12-18 16:30 IST: owner's real downloads recorded. Parcel summary #348 (ORD-2026-000592); Sales CSV #350 (51 rows, ₹65,150), Customers #351 (5 rows), Payments #352 (3 rows, ₹3,100); all This Month, Admin, scope All, IP present, one record each. WhatsApp unchanged (153 msgs, switches ON) | `77b98da` |
| 36C | Login & Security History (sign-ins ok/failed/denied, passwords, account / role / permission / team changes) in Developer → Security & Login | **Production Verified** 2026-12-18 17:32 IST: the owner's sign-in (row #353, Admin, IP 122.176.71.131) shown in Security & Login. No password text in any row. WhatsApp ON/ON, 153 msgs. Deployed 17:26–17:28, no migration | `b7c5000` |
| 36D | Employee Activity timeline (Developer tab, CSV export ≤ 10,000 rows recorded in Download History, View activity link on Employees) | **Production Verified** 2026-12-19 11:00 IST: owner's activity export = Download History #356 (4,732 rows, 814 KB, Admin, IP 122.176.71.131, all filters). Deployed 10:31–10:34, no migration. WhatsApp ON/ON, 155 msgs | `e4e4f1b` |
| 36E | Developer → System Information + Database & Storage (read-only); WhatsApp Messaging page moved to Developer → WhatsApp (still `message:manage`; old /settings/messaging link redirects); Settings sidebar group removed; Trash detail fix; daily 2-year clean-up of download/security logs | **Production Verified** 2026-12-31: owner confirmed System Information shows `0f46814` and all 3 new tabs (System Information, Database & Storage, WhatsApp) work. Deployed ~10:37 IST, after backup prePhase36E. Migration `20261220120000_phase36e_audit_target_user_index` applied (36 migrations, 0 failed): index added, exactly the 80 Trash rows got `targetUserId` (= meta.userId), result identical to the local rehearsal. All other tables unchanged; WhatsApp ON/ON, 300 msgs, 20 templates APPROVED. | `0f46814` |
| Language toggle | WhatsApp message language as a `[ हिंदी \| English ]` toggle in Add/Edit Customer (new customers start on हिंदी) and in Create Order (starts on the saved language; a change is saved with the order in one transaction and recorded in customer history). No migration | **Production Verified** 2026-12-31: owner confirmed the toggle works in Add Customer and Create Order (UI check; nothing saved: read-only check shows no new customers, orders, messages or language changes after the deploy). Deployed: Vercel ~11:14, Render ~11:15 IST, after backup preLanguageToggle. Read-only check: 36 migrations, all tables unchanged (only the template-check time at Render start; 20 APPROVED), WhatsApp ON/ON, 300 msgs, customer languages EN 523 / HI 71 unchanged. | `b1fae0a` |

`PHASE30_TODO.md` exists locally (untracked). It's left untouched on the owner's instruction.

- **Last completed task:** Phase 35 deployed and verified; delivery-report fault found and fixed (App secret).
- **In progress:** Phase 32 change "Resend for pre-go-live orders".
  - Files: `backend/src/services/messaging/resend.service.ts` and `dispatcher.ts`. Backend only, no migration.
  - New local test 19/19. Full regression on copies of the production backup: 710/710, 0 failures, 0 non-local
    requests (2026-12-18 11:39 IST). tsc + eslint clean.
  - Documented in `PHASE32_TODO.md` §22 (plus §7.1, §9.2, §13, Q16).
- **Verified 2026-12-18 ~12:00 IST:** staff Resend msg #145 (dispatch) for a pre-go-live order was created 11:56 IST → DELIVERED.
  Snapshot then: 153 outbound (DELIVERED 8, READ 3, SENT 18, SKIPPED 124), 29 status events.
- **Next exact action:** none pending for Phase 32. Resend dialog lint fix `28ceb9b` pushed 2026-12-18 (Vercel), to be confirmed in the app.
- **Post-push check (read-only, 11:50 IST):** migrations 34 / 0 failed; switches unchanged (both ON); goLive unchanged;
  outbound 144 (DELIVERED 1, READ 1, SENT 18, SKIPPED 124); status events 9; Customer 532 · Order 592 · Payment 186.
  On push, Render restarts the backend (no migration), so staff should pause for a few minutes.

## E. Pending approvals

| Item | Waiting for |
|---|---|
| Phase 36A prerequisite: Neon storage check | **Done 2026-12-18:** Free plan, 0.17 GB of 1 GB used; compute 40.32 of 100 CU-hrs |
| Show Brave by name (store `Sec-CH-UA` brands; see `PHASE36_TODO.md` section 3) | Idea only: kept in docs, **not to be built now** (owner, 2026-12-18) |
| Scrub a permanently deleted customer's old values from `CustomerActivity.metadata` / older Trash rows (found in 36D; 36D already hides them) | Owner decision |
| Fix 2 pre-existing 500-vs-400 issues (non-numeric order id; malformed JSON body) | Owner decision |
| Commit + push the Resend-for-old-orders change | Owner GO |
| Commit the local doc updates (`PHASE32_TODO.md`, this file) and the `ResendMessageDialog.tsx` lint fix | Owner GO |
| Remove `WHATSAPP_SEND_DISPATCH` from Render (optional, no effect now) | Owner GO |
| Delete the old claude.ai privacy-policy artifact (optional) | Owner |

There are no WhatsApp activation approvals pending: both types are ON, by the owner, in Admin.

## F. Backup and recovery

| Item | Value |
|---|---|
| Latest backup | 2026-12-31 11:07 IST, before the language toggle: `D:\pashuseva\backups\pashuseva-full-2026-12-31_1107IST-preLanguageToggle.dump` (SHA256 `fae84ba7…3c10d38a`, `.RESTORE.txt` alongside; restore identical to production on all 29 tables). Before that: 2026-12-31 10:29 prePhase36E, 2026-12-19 10:30 prePhase36D, 2026-12-18 17:24 prePhase36C, 16:06 prePhase36B, 15:12 prePhase36A |
| Restore test | Passed 2026-12-18 ~16:08 IST: every table count + content check identical to production (35 migrations, Order 593, AuditLog 345, OutboundMessage 153) |
| Restore note | Filter out Neon `pg_attver` lines (see the `.RESTORE.txt`) |
| Rollback, Phase 35 | Additive nullable columns: code can be reverted without dropping them |
| Rollback, Resend change | Code only: revert the commit |
| Rollback, Phase 36A | Additive nullable columns + indexes: revert the commit; columns can stay |
| Rollback, Phase 36B | Code only (no migration): revert the commit |
| Rollback, Phase 36C | Code only (no migration): revert the commit. Its SECURITY rows can stay (they are only read by Developer) |
| Rollback, Phase 36D | Code only (no migration, read-only feature): revert the commit. Activity-log export rows in Download History can stay |
| Rollback, Phase 36E | Revert the commit. The new index and the 80 filled `targetUserId` values are additive and can stay (old code ignores them) |
| Rollback, language toggle | Code only (no migration): revert the commit. Languages already saved stay valid (same EN/HI values) |

## Session handoff — 2026-12-18 ~12:20 IST

- **Completed:**
  - Phase 35 deployed and verified (10:36).
  - Delivery reports fixed (App secret) and confirmed by a real "delivered" event (11:20).
  - Resend-for-old-orders change built, tested and deployed.
  - First READ receipt received (status events: 9 by 11:50).
- **Tested:** new test 19/19; full local regression 710/710.
- **Committed / pushed / deployed today:**
  - `e605cf3` (Phase 35), live 10:36 IST;
  - `a7e5c76` (Resend for old orders), pushed 11:42 IST, live on Render ~11:43 IST (owner confirmed).
- **Production verified:** real Resend on a pre-go-live order (msg #145) → DELIVERED.
- **Also pushed:** `16ee054` (this file, docs only); `28ceb9b` (Resend dialog lint fix, frontend only → Vercel redeploy; tsc, eslint 0 errors, vite build OK, D5 35/35).
- **Unfinished:** confirm the Vercel deploy of `28ceb9b` is Ready and the Resend dialog opens normally.
- **Next step:** none pending beyond that check.

## Session handoff — 2026-12-18 ~13:10 IST (Phase 36A)

- **Built, locally tested:** Phase 36A (see `PHASE36_TODO.md` section 10). Every order Excel/PDF download writes
  one AuditLog row (module DOWNLOAD: who, role, IST time, filters, scope, rows, ₹ total, IP, device, outcome).
  New Admin-only sidebar item **Developer** (Overview + Download History). Trash and Settings → WhatsApp
  Messaging are unchanged.
- **Migration:** `20261219120000_phase36a_audit_log_columns`, additive (8 nullable AuditLog columns + 3 indexes).
- **Tests:** API 36/36 and browser 20/20, against a local copy of the production backup (`e_prod` → `p36a_prod`,
  dropped afterwards). WhatsApp outbox unchanged during the run. tsc + eslint clean on all changed files
  (the one eslint error in the repo is the old one in `CreateOrder.tsx`).
- **Not done:** no commit, no push, no deploy (owner's separate approval). 36B–36E not started.
- **After deploy, check:** whether the stored IP is the employee's (the left-most X-Forwarded-For through Vercel) or a proxy address.

## Session handoff — 2026-12-18 ~15:20 IST (Phase 36A deployed)

- Backup before deploy: `pashuseva-full-2026-12-18_1512IST-prePhase36A.dump`; restore test identical to production.
- `463580a` pushed 15:14 IST. Render (backend + migration) and Vercel (frontend) live by ~15:16 IST.
  Proof: `/api/developer/overview` changed 404 → 401, and the live bundle references the Developer chunks.
- Read-only check ~15:17 IST:
  - 35 migrations / 0 failed; AuditLog has the 8 new columns + 3 indexes; 344 rows, 0 download rows yet.
  - WhatsApp switches both ON (unchanged). Outbound 153 (SENT 18, DELIVERED 8, READ 3, SKIPPED 124), unchanged.
  - Order 593, Customer 532, Payment 186.
- **Next:** the owner does one real order download, then checks it in Developer → Download History (settings,
  time, and whether the IP is their own or a Vercel address). 36B–36E not approved.

## Session handoff — 2026-12-18 ~16:12 IST (Phase 36B deployed)

- Backup before deploy: `pashuseva-full-2026-12-18_1606IST-prePhase36B.dump`; restore test identical to production.
- `77b98da` (+ 3 doc commits) pushed 16:07 IST. Vercel live 16:08 (the bundle contains `/reports/download-log`).
  Render: no migration, so there's no public marker; the backend is confirmed by the owner's test download.
- Read-only check 16:10 IST:
  - 35 migrations / 0 failed; AuditLog 345 rows (1 download, #345 from 36A).
  - WhatsApp switches ON/ON; outbound 153, max id 153 (no new messages); one SENT→READ (normal webhook).
  - Order 593 · Customer 532 · Payment 186.
- **Production Verified 16:30 IST:** parcel summary #348 + Sales/Customers/Payments CSV #350–352 recorded correctly. 36C–36E not approved.
  The 2 pre-existing 500-vs-400 issues need an owner decision.

## Session handoff — 2026-12-18 ~17:30 IST (Phase 36C built, not deployed)

- 36C code is in the working tree, **uncommitted**. Local doc commits `9a5508a` and `251c289` are still unpushed.
- Record: `PHASE36_TODO.md` section 12.
- Tests on fresh local copies of the production backup:
  - 36C API 103/103, browser 32/32;
  - regression: 36A 36/36 + 20/20; 36B 26/26 + 18/18; 36B extended 92/92 + 39/39.
  - Test DBs dropped afterwards.
- Next: on the owner's GO, take a backup, commit, push. Then the owner signs in (and tries one wrong password) and checks Developer → Security & Login.
- Not bundled: the 2 pre-existing 500-vs-400 fixes (owner decision). 36D / 36E not approved.

## Session handoff — 2026-12-18 ~17:32 IST (Phase 36C deployed)

- Backup `pashuseva-full-2026-12-18_1724IST-prePhase36C.dump` (SHA256 `e6c22bef…ddaa2208`); restore identical on all 36 checks. Container and credentials removed.
- `b7c5000` + docs `9a5508a`, `251c289` pushed 17:26:01 IST. Vercel live 17:26:28. Render restarted ~17:27:51 (no migration).
- Read-only check 17:30 IST: nothing changed apart from the template `checkedAt` refresh time (normal on start). WhatsApp switches ON/ON, outbound 153.
- **Production Verified 17:32 IST:** owner's sign-in row #353 shown. Brave shows as "Chrome" (Brave sends Chrome's User-Agent on purpose). 36D / 36E not approved; the 2 pre-existing 500-vs-400 issues still need an owner decision.

## Session handoff — 2026-12-19 (Phase 36D built, not deployed)

- 36D code is in the working tree, **uncommitted**. Local doc commits `e796b40`, `cbe3e88`, `7f6bd58` are still unpushed.
- Record: `PHASE36_TODO.md` section 14.
- Tests on fresh local copies of the production backup:
  - 36D 62/62 API + 30/30 browser;
  - regression 36A / 36B / 36B-extended / 36C all passed (366 checks);
  - test DBs dropped.
- Next: on the owner's GO, take a backup, commit, push. Then the owner opens Developer → Employee Activity, tries
  View activity from Employees, and does one Export CSV (it should appear in Download History as "Activity log · CSV").
- Not bundled: the 2 pre-existing 500-vs-400 fixes, the Brave idea, and the purged-customer metadata scrub. 36E not approved.

## Session handoff — 2026-12-19 ~10:36 IST (Phase 36D deployed)

- Backup `pashuseva-full-2026-12-19_1030IST-prePhase36D.dump` (SHA256 `c8f379bc…3c1157b2`); restore identical on all 36 checks. Container and credentials removed.
- `e4e4f1b` + docs `e796b40`, `cbe3e88`, `7f6bd58` pushed 10:31:42 IST. Vercel live 10:32:12. Render restarted ~10:33:37 (no migration).
- Read-only check 10:35 IST: nothing changed. WhatsApp switches ON/ON, outbound 155.
- **Production Verified 11:00 IST:** owner's activity export recorded as Download History #356 (4,732 rows). 36E not approved. Not deployed, on purpose: the purged-customer metadata scrub and the 2 pre-existing 500-vs-400 fixes.

## Session handoff — 2026-12-31 ~10:45 IST (Phase 36E deployed)

- Backup `pashuseva-full-2026-12-31_1029IST-prePhase36E.dump` (SHA256 `69dfbadf…c3a5cc6`). Restore identical on all 29 tables
  (row counts + content). The migration was rehearsed on a copy of it: only the 80 Trash `targetUserId` values changed; no drift.
- Commit `0f46814` pushed with the 2 pending doc commits. Vercel live ~10:36, Render ~10:37 (migration applied).
- Read-only production check: 36 migrations / 0 failed; index present; 80/80 Trash rows filled; AuditLog content matches
  the rehearsal exactly; all other tables unchanged except the usual template-status refresh time at Render start
  (20 templates still APPROVED); WhatsApp ON/ON; Order 666, Customer 594, OutboundMessage 300.
- Not deployed, on purpose: the WhatsApp language toggle (still in the working tree, uncommitted; separate approval), 36F,
  the 2 pre-existing 500-vs-400 fixes, the purged-customer scrub, Brave naming.
- **Production Verified:** the owner confirmed System Information shows `0f46814` and all 3 tabs work.
- **Next:** nothing pending for 36E. Waiting on separate approvals: language-toggle deploy, 36F build.

## Session handoff — 2026-12-31 ~11:20 IST (language toggle deployed)

- Backup `pashuseva-full-2026-12-31_1107IST-preLanguageToggle.dump` (SHA256 `fae84ba7…3c10d38a`). Restore identical on all 29
  tables, no schema drift. Language API test rerun on a copy of today's data: 36/36 (WhatsApp dry-run, local only).
- Commit `b1fae0a` (8 language files only) pushed with doc commits `3bd8801`, `6e3bd0e`. Vercel ~11:14, Render ~11:15 IST.
- Read-only production check: 36 migrations / 0 failed; tables unchanged except the template-check time at Render start
  (20 APPROVED); WhatsApp ON/ON; Order 666, Customer 594 (EN 523, HI 71), OutboundMessage 300.
- **Production Verified:** owner confirmed the toggle works in Add Customer and Create Order (nothing saved during the check).
- **Next:** the first real order with a changed language should show "WhatsApp message language changed" (via Create Order) in customer history. Pending: 36F build (approval), owner decisions
  on the 500-vs-400 fixes and the purged-customer scrub.

## Session handoff — 2026-12-31 ~13:30 IST (Phase 36F built, not deployed)

- 36F code is in the working tree, **uncommitted** (owner: local build only). Local doc commits `5744c5d`, `881e4f0` are
  unpushed.
- Tests on copies of the 2026-12-31 11:07 backup restore: 36F API 146/146, browser 43/43; full regression passes
  (details in `PHASE36_TODO.md` section 19). Local test databases from today dropped; no test servers left running.
- Not bundled: the 2 pre-existing 500-vs-400 fixes, the purged-customer scrub, Brave naming.
- **Next:** owner's decision on deploying 36F (fresh backup + restore check + migration rehearsal first).

## Session handoff — 2026-12-31 ~15:10 IST (Phase 36F deployed + Production Verified)

- Backup `pashuseva-full-2026-12-31_1410IST-prePhase36F.dump` (SHA256 `8de79973…b98754e6c366e`). Restore identical on all
  29 tables; migration rehearsed on a copy (37 migrations, no drift, Session empty, User rows unchanged).
- Commit `ff29330` pushed with doc commit `881e4f0`. Vercel ~14:12, Render ~14:13 IST (migration applied). Nobody was
  signed out at release (`devicesSignedOutAt` set for nobody).
- Read-only check: 37 migrations / 0 failed; WhatsApp ON/ON, 20 templates APPROVED; Order 666, Customer 594.
- **Production Verified 15:06 IST:** owner confirmed System Information `ff29330`, "This device (you)", phone signed out
  by Admin from Active Users, and "Signed out by Admin" in Security & Login; read-only evidence matches (session
  reason `ADMIN` + SECURITY row at 15:06:37 IST).
- **Next:** Employee Activity WhatsApp areas deployment (owner approved 2026-12-31; backup
  `pashuseva-full-2026-12-31_1501IST-preWhatsAppAreas.dump` taken and restore-checked first).

## Session handoff — 2026-12-31 ~15:35 IST (Employee Activity WhatsApp areas deployed + Production Verified)

- Backup `pashuseva-full-2026-12-31_1501IST-preWhatsAppAreas.dump` (SHA256 `d44c2a80…c89e226d2`). Restore: 29 of 30 tables
  identical; Session differed only by live `lastSeenAt` updates.
- Commits `f699409` (docs, 36F verified) + `a36c057` (5 files) pushed 15:08 IST. Vercel live; Render restarted 15:09:58.
  No migration.
- Read-only check: 37 migrations / 0 failed; WhatsApp ON/ON, not paused, 20 templates APPROVED; no message sent by the deploy.
- **Production Verified ~15:31 IST:** owner confirmed all seven checks; export evidence Download History #459 (1,586 rows).
- Areas now: Orders · Customers (incl. the 428 backfill rows) · Products · Downloads · Sign-in & security · Trash ·
  WhatsApp notifications · WhatsApp consent · WhatsApp admin · Other (details in `PHASE36_TODO.md` section 20).
- This record is a local doc commit, to be pushed with the next approved push.
- Still open (owner decisions): the 2 pre-existing 500-vs-400 fixes, the purged-customer scrub, Brave naming (idea only).
