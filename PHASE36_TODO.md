# Phase 36 — Developer Control Center (Overview / Proposal)

**Status: 36A Deployed + Production Verified 2026-12-18 (commit `463580a`; section 10). 36B Deployed + Production Verified 2026-12-18, commit `77b98da` (section 11). 36C Deployed + Production Verified 2026-12-18, commit `b7c5000` (section 12). 36D Deployed + Production Verified 2026-12-19, commit `e4e4f1b` (section 14). 36E Deployed + Production Verified 2026-12-31, commit `0f46814` (sections 16–17). 36F (Active Users & Sign-in Sessions) Deployed + Production Verified 2026-12-31, commit `ff29330` (sections 15, 18, 19). Employee Activity WhatsApp areas Deployed + Production Verified 2026-12-31, commit `a36c057` (section 20).**
Source: the owner's pasted "Developer Tab / Developer Control Center" proposal, checked against
the code as it is at commit `28ceb9b`.

**Owner's top priority:** who downloads order details, the date and time, and the settings
(filters) they used.

---

## 1. What already exists

The CRM already records much of this. Phase 36 should build on it, not start again.

| Already in the code | Where | What it records | Gap |
|---|---|---|---|
| `AuditLog` table | `schema.prisma` (id, userId, action, meta JSON, createdAt) | Deleting, restoring and permanently deleting Customers, Orders, Products and Employees. WhatsApp: resend, resume, template refresh, on/off switches, resolving UNKNOWN messages | No module/record columns, no IP/device, no result. Only an index on `userId`. There is **no page that lists it**: it shows only inside the Employee Trash detail (`findAuditAbout`) and next to the WhatsApp switches |
| `OrderActivity` | per order | action + **oldValue/newValue** for order edits | Shown only on that order's page. There is no "everything this employee did" view |
| `CustomerActivity`, `ProductActivity`, `StockHistory`, `DeliveryTracking`, notes | per record | create/edit history with `createdById` | Same: shown per record, never per employee |
| `OutboundMessage` + `MessageStatusEvent` | Phase 32 | every WhatsApp message, attempt, retry, skip, delivery or read event | Already a full log. Shown in Settings → WhatsApp Messaging |
| Trash page `/trash` | Admin only | deleted records, restore, 10-day purge | Already complete |
| `User.lastLoginAt`, `reviewedBy/At`, `suspendedBy/At` | User row | last login, who approved or suspended | Only the **latest** value, no history. Failed logins are not recorded anywhere (the rate limiter only blocks them) |
| `logger.ts` | console → Render logs | errors and warnings | Not stored. Render keeps logs only a short time |

### Not recorded today (important)

- **Order Excel/PDF downloads** (`GET /orders/export/excel`, `/orders/export/pdf`): **not logged at all.**
  The filters are `dateFrom`, `dateTo`, `payment` (all/paid/unpaid), `district`, `delivery`
  (all/delivered/undelivered). The downloader's Data Scope (All / Team / Own) also limits the rows.
- **Reports page CSV downloads** (3 buttons, `exportToCsv` in `Reports.tsx`): the file is made **in the
  browser**, so the server never sees these downloads.
- **Parcel summary PDF** (`/orders/:id/parcel-summary`): made on the server, not logged.
- **Print order** (`window.print()`): happens only in the browser.
- Login success/failure history, approve/reject, suspend/reactivate, role change, permission
  grant/removal, Employee name/email edits: **none of these are in AuditLog**.

---

## 2. Priority feature: Download & Export History

For each order download, record:

| Field | Example | Source |
|---|---|---|
| Who | User id + **name and role at that moment** (kept even if the employee is renamed or deleted) | `req.user` |
| When | stored in UTC, shown in IST: 18 Dec 2026, 10:20 AM | `createdAt` |
| What | Orders → Excel / PDF | the route |
| Settings used | Date 11 Dec – 18 Dec 2026 · Payment: Unpaid · District: Hisar · Delivery: All | the parsed `orderExportFiltersSchema` |
| Data Scope | All / Team / Own | the acting user |
| Result | rows in the file (e.g. 142), total ₹ amount, file size | `rows.length` + the summary the export already builds |
| Outcome | Success / Failed / **Denied** (no `order:export` permission) | handler + `authorize` |
| Where from | IP address + browser/OS/device (short form) | `req.ip` works now because `trust proxy` is set; `User-Agent` |

How it works (no extra clicks for staff):
- Write one AuditLog row inside the Excel/PDF handler, after the file is built and before it is sent.
  A failed build is recorded as Failed.
- **Do not log `/export/count`**: it is the preview number shown while staff change filters, so logging
  it would add many meaningless rows.
- Reports CSV: the browser sends one small `POST /audit/download` call when the CSV is made. This
  depends on the browser, so a technical user could skip it; it is fine for normal staff. The
  alternative is moving CSV generation to the server (more work).
- Parcel summary PDF: log it the same way (one row, order number).
- Print: optional. We can log a "Print clicked" event, but the browser cannot confirm the page was printed.

**Decision for the owner:** if the log write fails (rare), do we (a) still allow the download
(recommended: downloads never break) or (b) block it so nothing goes unrecorded?

---

## 3. What we need, what we don't

### Need (high value, matches how the CRM is used)

1. **Download & Export History** (section 2): the main request.
2. **Security & Login log**: login success, **failed login** (the email that was tried, never the
   password), password change/reset, approve/reject, suspend/reactivate, role change, permission
   granted/removed. These events happen rarely, so they add little data.
3. **Employee Activity page**: one timeline per employee. It is built by **reading the tables we already
   have** (AuditLog + OrderActivity + CustomerActivity + ProductActivity + StockHistory, all by
   `createdById`), so the old/new values for order edits appear without storing them twice.
4. **Developer Center shell**: an Admin-only page with tabs and filters (employee, date preset
   Today/Yesterday/7/30/Custom, module, action, result, record ID, text search), pagination, and
   "export this filtered log". That export is itself logged.
5. **Close the AuditLog gaps**: write rows for the user/permission events listed in section 1.

### Useful later (medium)

- Old/new values for **customer** edits, where `CustomerActivity.metadata` doesn't already have them.
  Store **only the fields that changed**, never the whole record.
- Activity counts on each employee card (orders created, downloads, last activity).
- A System Information panel: git commit, build time, latest migration name, WhatsApp on/off, DB size.
  Cheap to build because it is read-only.
- Retention cleanup (section 5) inside the existing daily in-process job (the same one that purges Trash).
- **Show Brave (and similar browsers) by name** (owner: keep in docs, don't build yet, 2026-12-18).
  - Brave sends Chrome's exact User-Agent, so the Developer pages show it as "Chrome".
  - Fix: also store the browser's `Sec-CH-UA` brand list on download and security rows, and prefer it when
    naming the browser.
  - Firefox and Safari don't send that list, so the User-Agent stays the fallback. It only helps new rows.

### Don't need (skip or defer, with reasons)

| Proposed item | Why not |
|---|---|
| **Session ID** | Login uses stateless JWTs, so there are no sessions to record. Adding a sessions table is its own project |
| **Logout tracking** | Logout only clears the token in the browser, and closing the tab never logs out. The result would be unreliable |
| **Tamper detection / hash chain** | Too much for a small team. No staff screen can edit or delete logs, and only the DB owner can. Revisit if needed for legal reasons |
| **Errors & Debug Logs with stack traces in the DB** | Every error becomes a DB write, and stack traces may contain data. Use Render logs now, or a free error tracker (e.g. Sentry) later |
| **Request ID** | Only useful together with an error tracker. Defer with it |
| **Developer Settings: feature flags** | Already exists: the Phase 35 Admin switches. Nothing new needed |
| **Retention as a settings screen** | Set a fixed rule in code (section 5); a settings UI isn't needed |
| **Logging page views / every GET** | This is the step that **would** make the DB grow fast and the site slower. Log changes and downloads only, never reads |
| **"Other activity" catch-all** | Too vague to filter on. Each event gets a clear name instead |
| **Mandatory "Reason" for deletes** | Goes against the no-extra-clicks rule for staff forms. At most an **optional** reason field |
| **WhatsApp System Logs as a new log** | It already exists (`OutboundMessage` + `MessageStatusEvent`). Link to it or move it; don't rebuild it |
| **Copying OrderActivity etc. into AuditLog** | Would store the same data twice. Read both instead |

---

## 4. Effect on speed

| Area | Effect | Why |
|---|---|---|
| Staff pages (orders, customers, products) | **No noticeable change** | One small insert (~2–10 ms) per **change** action. No logging on page loads or lists |
| Order downloads | **No noticeable change** | Building the Excel/PDF takes far longer than one insert |
| Login | +1 insert, not noticeable | |
| Developer Center itself | Fast **if** built correctly | Must be paginated (e.g. 50 rows) and indexed on `createdAt`, `(userId, createdAt)` and `(module, createdAt)`. Never load "all logs" at once |
| Existing `findAuditAbout` | Gets slower as the log grows | It searches inside the JSON `meta.userId` with no index. Fix: a real `targetUserId` / `recordId` column |
| Frontend bundle | None for staff, **if** the Developer pages are lazy-loaded | Admin-only code shouldn't be added to the bundle every user downloads (`App.tsx` currently has no `lazy()`) |
| Render backend | No new background load | Cleanup runs once a day in the existing interval |

---

## 5. Effect on the database

Yes, the database will grow, by a manageable amount. Rough estimate (each row is about
0.5–1 KB including indexes; changed-fields-only JSON):

| Source | Likely volume | Size |
|---|---|---|
| Downloads (Excel/PDF/CSV/parcel) | ~10–50 / day | < 2 MB / year |
| Logins + failed logins | ~20–100 / day | ~10–30 MB / year |
| User/permission/admin events | a few / week | negligible |
| Full write logging later (every create/edit) | ~500–2,000 / day | ~150–600 MB / year: **the only part that needs care** |

- Section 2 + the login log alone add **only tens of MB per year**.
- The Employee Activity timeline adds **nothing**, because it reads tables that already exist.
- **Retention rule (proposed):** downloads + security logs kept **2 years**. Any future general
  activity log kept **12 months**. Older rows are deleted by the daily job.
- **Before building:** the owner checks the current DB size and storage limit in the Neon console
  (a read-only look; Claude must not query the live DB).
- Backups (`pg_dump`, see the DB backup memory note) get slightly larger.

---

## 6. How the website changes

- **Staff (Employee/Manager):** see nothing new and get no extra clicks. Their downloads and logins
  are recorded in the background.
- **Admin:** a new **Developer** item in the sidebar (Admin-only, like Trash).
- **Database:** one migration. AuditLog gains **nullable** columns (`module`, `recordId`,
  `targetUserId`, `result`, `ip`, `userAgent`, `actorName`, `actorRole`) and new indexes. Existing rows
  stay valid, so the migration is safe on deploy (Render runs `prisma migrate deploy` on start).
- **Privacy:** logs contain customer names and numbers (in old/new values) and staff IPs, so they are
  Admin-only. Never store passwords, JWTs, reset tokens or the WhatsApp token. The public privacy policy
  (Phase 34) may need a line saying staff activity is logged.
- **Who can view:** Admin only, built in like Trash, not a grantable permission. Admin actions are
  logged too. No screen can edit or delete log rows.

---

## 7. Developer section structure (owner-corrected 2026-12-18)

The main sidebar stays as it is (Dashboard, Orders, Customers, Products, Employees, Reports,
Categories, **Trash**), plus one new **Developer** item. Developer pages:

| Developer page | Content | Built in |
|---|---|---|
| Overview | Count cards + latest events across all logs | 36A (basic), grows each step |
| Download & Export History | Section 2. Clicking a row opens the full details: employee + role at the time, exact time, format, rows, ₹ total, every filter, data scope, IP/device, outcome | 36A (orders), 36B (CSV, parcel) |
| Employee Activity Timeline | Employee selector → timeline across modules (reads the existing tables) | 36D |
| Security & Login Logs | Logins, failed logins, password, approve/reject, suspend, role, permissions | 36C |
| Audit Logs | All `AuditLog` rows with filters (deletes/restores, WhatsApp admin actions, user events) | 36D |
| **WhatsApp Messaging** | **The whole current Settings → WhatsApp Messaging page moves here**: Sending switches, Queue, Message templates, Needs attention | 36E |
| System Information | Commit, build time, latest migration, `/health`, WhatsApp on/off | 36E |
| Database & Storage Information | DB size, largest tables, log row counts + retention status (read-only queries from the app) | 36E |
| Active Users | Who is signed in, device, last activity; sign out one device or all of a person's devices (section 15) | 36F (plan only) |

**Trash is NOT in the Developer section.** It stays in the main sidebar where it is now (owner decision).

### Moves

| Current place | Move? | Note |
|---|---|---|
| Settings → WhatsApp Messaging (all 4 cards) | **Yes → Developer → WhatsApp Messaging** | The old Settings link is removed. Redirect `/settings/messaging` to the new address so bookmarks still work |
| Employee audit history (inside the Employee Trash detail) | **Yes** | Becomes part of the Employee Activity Timeline |
| `/health` endpoint | **Yes** | Shown in System Information |
| Trash `/trash` | **No** | Stays in the main sidebar |
| Employees, Reports, Categories, Orders, Customers, Products | **No** | Business pages, unchanged |

### ⚠ Access conflict to settle before 36E

WhatsApp Messaging is gated on the **`message:manage` permission**, not on the Admin role. An Admin
can grant it to a Manager (`PermissionPicker` lists it). The Developer section is planned as Admin-only.
If the page moves there unchanged, any non-Admin with `message:manage` loses the switches and
Needs attention. Options:

- **(a) Recommended:** keep the page's own `message:manage` gate. A non-Admin with that permission
  sees the Developer item with **only** the WhatsApp Messaging tab. Everything else in Developer stays
  Admin-only.
- **(b)** Make WhatsApp Messaging Admin-only too. Only safe if no Manager holds `message:manage`
  (the owner checks this in Employees → permissions; Claude must not query the live DB).

---

## 8. Proposed order of work (each step can ship on its own)

| Step | Content | Size |
|---|---|---|
| 36A | AuditLog columns + indexes migration; **order Excel/PDF download logging**; Developer page with a **Download History** tab (filters, pagination) | Small–Medium: **delivers the priority request** |
| 36B | Reports CSV + parcel summary logging | Small |
| 36C | Security & Login log (login ok/fail, password, approve/reject, suspend, role, permissions) | Small–Medium |
| 36D | Per-employee Activity timeline (reads existing tables) + all-activity view with filters + export of the filtered log | Medium |
| 36E | Move the **whole** WhatsApp Messaging page into Developer, add System Information + Database & Storage Information, fix `findAuditAbout`, retention cleanup | Small–Medium |
| 36F | Active Users & Sign-in Sessions: new `Session` table, sign out a device, new Security events (section 15) | Medium (first step since 36A with a migration) |

**Note:** 36A delivers the download history only. The complete employee timeline arrives in 36D.

## 9. Decisions (owner's direction, 2026-12-18)

| # | Question | Direction |
|---|---|---|
| 1 | Scope | The section 3 Need / Don't need lists, as written |
| 2 | Download log write fails | **Allow the download**, write a warning to the server log |
| 3 | Reports CSV | Browser-side logging first; server-side generation possibly later |
| 4 | Retention | 2 years for downloads/security, 12 months for general activity |
| 5 | Developer access | Admin only (see the WhatsApp exception, section 7) |
| 6 | Moves | **The whole WhatsApp Messaging page → Developer. Trash stays in the main sidebar, not in Developer** |
| 7 | Rollout | 36A first and test it fully, then 36B–36E one at a time |

**Still open:**
- WhatsApp access: option (a) or (b) in section 7. Needed before 36E only.
- Prerequisite before 36A: the owner checks the current Neon DB size and storage limit
  (read-only, in the Neon console).
- **GO to start 36A.** Nothing has been built.

---

## 10. Phase 36A: completion record (2026-12-18)

**Status: Deployed** 2026-12-18 ~15:16 IST, commit `463580a`, after backup `pashuseva-full-2026-12-18_1512IST-prePhase36A.dump`.
Production read-only check passed (35 migrations / 0 failed; WhatsApp unchanged). **Production Verified:** the owner's
real download appeared in Developer and the recorded IP matches theirs.
36B–36E not started.

### What was built

| Part | Files |
|---|---|
| Migration (additive: 8 nullable AuditLog columns + indexes on `createdAt`, `(userId, createdAt)`, `(module, createdAt)`) | `backend/prisma/migrations/20261219120000_phase36a_audit_log_columns/`, `schema.prisma` |
| Download logging, never blocks the download | `backend/src/services/downloadLog.service.ts` |
| Excel/PDF handlers write SUCCESS (rows, ₹ total, file size, time taken) or FAILED (error + the filters as sent) | `backend/src/controllers/order.controller.ts` (`sendOrderExport`) |
| DENIED: the same `order:export` check, plus a log row | `authorizeOrderDownload` in `backend/src/middleware/authorize.ts`, used in `routes/api/orders.ts` |
| Admin-only read API: `GET /api/developer/overview`, `/downloads` (filters + pagination), `/downloads/employees` | `backend/src/{routes/api,controllers,services,schemas}/developer*` |
| Sidebar **Developer** (Admin only, below Trash). Pages Overview + Download History, details dialog, lazy-loaded | `frontend/src/pages/developer/*`, `components/developer/*`, `lib/developer.ts`, `App.tsx`, `Sidebar.tsx` |

Each row records:
- who did it, with name and role at the time;
- the time (UTC, shown in IST);
- format and outcome (Success / Failed / Denied);
- the filters as sent (date from/to, payment, district, delivery);
- the effective data scope (All / Team / Own);
- row count, ₹ total, file size and duration;
- IP address, the X-Forwarded-For chain and User-Agent (shown as e.g. "Chrome · Windows · Desktop").

`/orders/export/count` (the dialog's preview number) is deliberately not logged.

### Unchanged (per the owner's instructions)
- Trash: still its own item in the main sidebar.
- Settings → WhatsApp Messaging: page, link and access unchanged. Its move into Developer, with option (a)
  access, is 36E. No messaging code was touched; the WhatsApp outbox was unchanged during the tests.
- The download dialog: no new clicks for staff.

### Tests (local only: Docker DB `p36a_prod` = copy of the `e_prod` production-backup restore, dropped afterwards)
- Migration applied cleanly on the production-shaped copy; the 333 existing AuditLog rows were intact.
- **API 36/36:**
  - SUCCESS rows for Admin (ALL), Manager (TEAM) and Employee (OWN). Row count equals the preview count.
  - File size equals the bytes received. Filters are stored as sent.
  - DENIED for an employee without `order:export` (403).
  - FAILED for an invalid filter (400).
  - **A simulated log-write failure (DB trigger) still returned the file.**
  - The count preview is not logged.
  - Manager/Employee get 403 on all Developer APIs; logged-out users get 401.
  - All filters, the date range and pagination work. The overview counts are correct.
  - The WhatsApp outbox was unchanged.
- **Browser 20/20 (Playwright):**
  - A real Orders → Download Orders → Excel download appears at the top of Developer → Overview with the
    right settings.
  - The details dialog shows every field.
  - Filters, Yesterday (empty state) and the Custom range work.
  - No page errors. No sideways overflow at 390 px width.
  - A Manager sees no Developer link and gets "no access" at `/developer/downloads`.
- tsc (backend + frontend), vite build and eslint are clean on all changed files. The Developer code is in
  separate chunks (main bundle unchanged).

### Open points
- ~~Owner: check the Neon DB size and storage limit~~ **Done 2026-12-18 (owner, Neon console):** Free plan, 1 GB storage
  per project; storage used 0.17 GB (17%), history 0 GB; compute 40.32 of 100 CU-hrs; network 0.11 GB. 36A adds
  under 2 MB a year, so there's plenty of headroom.
- ~~After deploy: check the stored IP~~ **Done 2026-12-18:** production row #345 stored the client IP (the left-most
  `X-Forwarded-For` entry; the chain is client → Vercel/AWS → Render/Cloudflare → internal). The owner confirmed it
  matches their own IP. Original note: The app stores the left-most
  `X-Forwarded-For` entry and keeps the whole chain in the details as "Proxy chain". That chain depends on
  how Vercel's `/api` rewrite forwards the client address, so it can't be tested locally.
- Downloads made before the deploy were never recorded, so the history starts at deploy time.

---

## 11. Phase 36B: completion record (2026-12-18)

**Status: Deployed** 2026-12-18 ~16:10 IST, commit `77b98da`, after backup `pashuseva-full-2026-12-18_1606IST-prePhase36B.dump`.
The read-only production check passed. **Production Verified 16:30 IST:** the owner's real parcel summary
(#348, ORD-2026-000592) and Sales/Customers/Payments CSVs (#350–352) were recorded once each, with the correct
period, rows, ₹ totals, role, scope and IP.
**No migration:** it uses the 36A AuditLog columns. 36C–36E not started.

### What was built

| Part | Files |
|---|---|
| Shared download log now has a **type** (`meta.source`): ORDERS, SALES_REPORT, CUSTOMERS_REPORT, PAYMENTS_REPORT, PARCEL_SUMMARY. The 36A order action texts are unchanged, so production row #345 still reads correctly (type taken from its action text) | `backend/src/services/downloadLog.service.ts` |
| **Parcel summary PDF**: SUCCESS (order number, record id, file size, time) or FAILED. No access → 403 before anything is recorded (they can't see the order at all) | `order.controller.ts` (`getParcelSummaryPdf`) |
| **Reports CSV** (Sales, Customers, Payments): the browser makes the CSV, then sends `POST /api/reports/download-log` | `frontend/src/lib/downloadLog.ts`, `pages/Reports.tsx`, `backend/src/controllers/downloadLog.controller.ts`, `routes/api/reports.ts`, `schemas/developer.schema.ts` |
| Developer: new **Download type** filter, CSV format, per-type settings in the table and details | `frontend/src/lib/developer.ts`, `components/developer/*`, `pages/developer/*`, `backend/src/services/developer.service.ts` |

How the Reports CSV recording works:
- The call is fire-and-forget (`keepalive`): it never delays or blocks the CSV, and a failure is ignored (decision #2).
- It is gated on `report:view`, the same permission as the reports themselves.
- The body is strict and bounded: only the report, period (+ custom dates), method, employee, row count and total
  are stored. Never the file's contents.
- The employee's name is looked up on the server. The total can be negative (payment reversals are negative rows).
- It depends on the browser, so a technical user could skip it (decision #3 accepted this). Moving CSV generation
  to the server can come later.
- Each row stores the downloader's Data Scope: the order scope for sales and payments, the customer scope for customers.

### Tests (local only: Docker copy `p36b_prod` of the `e_prod` production-backup restore, dropped afterwards)
- **36B API 26/26:**
  - parcel SUCCESS, with order number / record id / size;
  - no access → 403, and a missing order → 404, with nothing recorded;
  - the three report CSVs, including a Manager's TEAM scope, custom dates, the payment method, the employee name
    resolved and a negative total;
  - invalid bodies → 400, no `report:view` → 403, logged out → 401, with nothing recorded;
  - the 36A-shaped row (no type) shows as Orders · Excel;
  - the type/format filters and their combinations, and the overview counts;
  - WhatsApp outbox unchanged.
- **36A API suite re-run on the 36B code: 36/36** (no regression).
- **Browser 18/18:**
  - Reports → Sales / Customers / Payments → Export CSV still download the same files, and each is recorded (204).
  - Print Parcel Summary still opens the PDF.
  - Download History shows all 4 with their settings, and the type/format filters and details work.
  - The Overview counts all types.
  - No page errors, and no requests outside localhost.
  - A Manager still has no Developer link.
- tsc (both sides), vite build and eslint on the changed files are clean. No invisible characters.

### Not included (by design)
- The browser **Print** button on an order (`window.print()`) is still not recorded. The browser can't confirm
  anything was printed (plan section 2).
- The Orders report tab has no CSV button, so there's nothing to record.

### 36B extended testing (owner's 10-point list, 2026-12-18): 231 / 231 passed

**Code tightened by this testing** (all in 36B's own code). Invalid requests must not create false records,
so `POST /api/reports/download-log` now refuses (400, nothing recorded) any of these:
- an impossible date (`2026-13-45`, `2026-02-30`);
- a reversed range (from after to);
- dates without the Custom period;
- 0 rows (the page makes no file for an empty report);
- method or employee filters on a non-payments report;
- the employee filter from a non-Admin (the Payments report applies it only for Admins);
- an unknown employee id.

The page also skips the call when there are 0 rows.

| Suite (local copies of the production backup, dropped afterwards) | Result |
|---|---|
| **New:** extended API suite, by item: 1 type filter 9 · 2 data accuracy 12 · 3 filter accuracy 9 · 4 permissions 19 · 5 failure handling 6 · 6 invalid requests 25 · 8 duplicates 7 · 9 parcel 4 · 10 WhatsApp 1 | **92 / 92** |
| **New:** extended browser suite: CSV accuracy + filters 14 · failure handling 6 · duplicates + parcel 4 · Developer type filter + IST 9 · permissions UI 5 · WhatsApp 1 | **39 / 39** |
| Regression: 36A API suite | 36 / 36 |
| Regression: 36A browser suite (one expected text updated: "No downloads match…") | 20 / 20 |
| Regression: 36B API suite | 26 / 26 |
| Regression: 36B browser suite | 18 / 18 |

Highlights:
- **Recorded numbers match the files.** Order Excel row count and ₹ total equal the file's own "Orders:" and
  "Total Amount" lines. CSV rows and ₹ sums equal the downloaded CSV, and the CSV dates/methods match the filters picked.
- **IST:** the stored instant is the request time, and 09:54 UTC shows as 3:24 pm IST.
- **Permissions:**
  - Admin and the authorized Manager can record;
  - the unauthorized Manager, the Employees and logged-out users get 403/401 with no record;
  - all non-Admins are blocked from Developer.
- **Failures never interrupt a download:**
  - with the database refusing records: order Excel/PDF, parcel and CSV all still download;
  - with the browser's log call blocked: the CSV still downloads, and staff see no error.
- **One click = one record:** for every download type, including the Download Orders dialog's filter previews
  (never recorded), and nothing turns up late.
- **WhatsApp:** messages, status events and switches identical before and after every suite.

**Test bugs fixed during the run (not app bugs):**
- the test's DB reader read UTC as local time;
- one test order wasn't actually outside the employee's access;
- one check ran before the Reports button had loaded.

**Pre-existing issues found (NOT from Phase 36; not changed, no false records). Owner decision needed:**
1. `checkOrderAccess` turns a non-numeric order id (`/orders/abc/…`) into a 500 instead of 400. This affects every
   `/orders/:id` route. Fix: validate the id → 400.
2. A malformed JSON request body gives 500 instead of 400 on every POST route (`errorHandler` doesn't map
   `express.json` parse errors). Fix: map `entity.parse.failed` → 400.

## 12. Phase 36C: completion record (2026-12-18), Login & Security History

**Status: Approved for production by the owner 2026-12-18.** Backup first: `pashuseva-full-2026-12-18_1724IST-prePhase36C.dump`
(SHA256 `e6c22bef…ddaa2208`). The restore test was identical to production on all 36 checks.

**Deployed** 2026-12-18:
- Commit `b7c5000` pushed 17:26:01 IST, together with doc commits `9a5508a` and `251c289`.
- Vercel was live at 17:26:28: the bundle has the `SecurityHistory` page.
- Render restarted ~17:27:51: the startup template refresh time shows it. No migration.

Read-only check 17:30 IST, the same as before the push:
- 35 migrations / 0 failed;
- Order 593, Customer 532, Payment 186, User 48;
- AuditLog: 344 older rows + 8 DOWNLOAD rows, max id 352;
- WhatsApp switches ON/ON, not paused;
- outbound 153, max id 153: DELIVERED 9, READ 5, SENT 15, SKIPPED 124;
- 20 templates, all APPROVED. Only their `checkedAt` changed, from the normal refresh on every backend start (Phase 32).

No SECURITY rows yet: nobody had signed in since the deploy. Next: the owner signs in (and optionally types one wrong password),
then opens Developer → Security & Login.
**No migration:** it uses the 36A AuditLog columns (`module`, `targetUserId`, `result`, `ip`, `userAgent`,
`actorName`, `actorRole`). WhatsApp code untouched. Kept separate from the 2 pre-existing 500-vs-400 fixes (section 11).

### What is recorded (AuditLog, `module = 'SECURITY'`)

| Event | Results | Who / which account | Details kept |
|---|---|---|---|
| Sign-in | Success; Failed (no account with this email, wrong password); Denied (account in Trash, deactivated, suspended, rejected) | Success: the user. Failed/Denied: nobody signed in; the account if the email exists | The email typed (lower-case) and the reason |
| Password changed (signed in) | Success; Failed (current password wrong) | The user | — |
| Password reset requested (forgot password) | Success (account exists); Failed (no account) | Nobody signed in; the account | The email typed |
| Password reset by link | Success; Failed (link invalid / expired) | The account owner | — |
| Account created | Success; Denied | The Admin / Manager; the new account | Name, email, role, Manager |
| Name / email edited | Success; Denied | Editor; account | Each changed field: from → to |
| Approved / rejected | Success; Denied | Admin; account | Role asked for, role given, permissions, data scopes / status |
| Suspended / reactivated / activated-deactivated | Success; Denied | Admin / Manager; account | Status from → to |
| Role changed | Success | Admin; account | Role from → to |
| Permissions changed | Success; Denied (e.g. a Manager trying to grant WhatsApp messaging) | Editor; account | Permissions added, removed; data scope from → to |
| Added to / removed from a Manager's team | Success | Admin; Employee | Manager |

Every row also has the date and time, the IP (left-most X-Forwarded-For, as in 36A), the proxy chain, the device and the browser.

Rules:
- **Never recorded:** passwords (typed or new), reset-link tokens, password hashes. Tested by searching the whole log.
- **Never blocks:** a failed log write is only a server warning. Sign-in, password and account changes go ahead
  (tested with the database refusing SECURITY rows).
- **Responses unchanged:** a wrong password and an unknown email still give the identical 401 message (no email
  probing). Forgot password still answers the same either way.
- **Denied** = the server refused an account change for lack of authority (403 in the action). Validation
  refusals (400 / 404, e.g. "not pending") change nothing and are not recorded.
- **Not recorded, by design:**
  - sign-out (plan);
  - signups (the approval is recorded);
  - requests refused by the route's role check before the action (a Manager on an Admin-only route, an Employee
    on /users);
  - sign-in attempts over the rate limit (5 per 15 min per IP). These are refused before the sign-in code, and
    keeping them out bounds how much a flood can write.
- **Account deletions before 36C:** the existing Trash rows ("Deleted / Restored / Permanently Deleted
  Employee / Manager") are shown in the same history. They have no IP or device, and their writes are
  unchanged. The Trash detail page history is unchanged (36C rows don't use `meta.userId`).

### Files

| Part | Files |
|---|---|
| Security log service (events, `recordSecurity`, `withSecurityLog`, account snapshot without the hash) | `backend/src/services/securityLog.service.ts` (new); `downloadLog.service.ts` now exports `clientIp` / `clip` |
| Sign-in reasons (same status and message as before) and password events | `backend/src/services/auth.service.ts`, `controllers/auth.controller.ts` |
| Account / role / permission / team changes | `backend/src/controllers/user.controller.ts` (services unchanged) |
| Admin-only read API: `GET /api/developer/security` (from, to, person, event or group, result, page, pageSize ≤ 100), `GET /api/developer/security/people`, overview counts | `developer.service.ts`, `developer.controller.ts`, `routes/api/developer.ts`, `schemas/developer.schema.ts` |
| Developer → **Security & Login** tab: date presets, Person / Event / Result filters, 25 per page, details dialog; Overview cards for sign-ins today, failed sign-ins (7 days) and account changes (7 days) | `frontend/src/pages/developer/SecurityHistory.tsx`, `components/developer/SecurityTable.tsx`, `SecurityDetailsDialog.tsx`, `FilterSelect.tsx` (shared with Download History), `lib/developer.ts`, `DeveloperLayout.tsx`, `DeveloperOverview.tsx`, `App.tsx` |

Size: a few rows per staff sign-in / change; a typical day well under 100 rows (about 0.5 KB each).
Retention stays as decided: 2 years (cleanup job in 36E).

### Tests (local only: fresh Docker copies of the `e_prod` production-backup restore, dropped afterwards)

| Suite | Result |
|---|---|
| **New:** 36C API: sign-ins 20, passwords 10, account changes 18, denied 6, Developer API 36 (access, every filter, groups, older rows, person, dates, paging, invalid filters → 400, overview), never blocks 5, separation from downloads / Trash 7, WhatsApp 1 | **103 / 103** |
| **New:** 36C browser: sign-in screen unchanged 3, Overview cards 3, Security & Login page 20 (IST time, rows, filters, details, older rows, empty state, paging, Download History still fine), access (Manager / Employee: no link, no access) 4, mobile 2 | **32 / 32** |
| Regression: 36A API / 36A browser | 36 / 36 · 20 / 20 |
| Regression: 36B API / 36B browser | 26 / 26 · 18 / 18 |
| Regression: 36B extended API / browser | 92 / 92 · 39 / 39 |

tsc (both sides), vite build and eslint on all changed files are clean. No invisible characters. No requests outside localhost.
WhatsApp messages, statuses and switches identical before and after.

Found and fixed during testing:
- older Trash rows don't store the actor's role, so the dialog said "(No role at the time)". It is now left out.
- empty "Permissions removed" lists are hidden.

Test-side mistakes fixed (not app bugs):
- Akash has All/All data scope, so he may act on any account. The test now limits him to his team for the Denied checks.
- PostgreSQL JSON key order.
- The trailing space in "Vikas ".
- Counting the "change password back" step.
- The earlier suites' own DB setup and their order (API then browser on one copy).

**Production Verified 17:32 IST:**
- The owner's sign-in shows in Security & Login. It is row #353: Login SUCCESS, Administrator / Admin, IP 122.176.71.131 (the owner's own, as in 36A).
- The row holds only the email, event and proxy chain. No SECURITY row contains password or hash text.
- WhatsApp ON/ON, 153 messages, unchanged.

The owner uses **Brave**, but it is shown as "Chrome". Brave deliberately sends exactly Chrome's User-Agent
(privacy: it blends in with Chrome users), so nothing in the stored text can tell them apart. A later improvement, **kept in docs only on the owner's instruction, not to be built now** (section 3, "Useful later"), is to also store the browser's `Sec-CH-UA` brand list, which Chromium browsers send to HTTPS sites.

## 13. Phase 36D: Employee Activity Timeline (plan; approved 2026-12-18 with all 3 recommendations, built: see section 14)

### Goal
Admin only: one place to see **everything a staff member did, in time order**, built **only from records that
already exist**. No new logging, no new tables, no migration, no change to any existing screen or WhatsApp.

### Sources (checked against a local copy of the production backup, 2026-12-18)

| Source | Rows | What it adds to the timeline | Actor |
|---|---|---|---|
| `OrderActivity` | ~3,070 | Order created, status / delivery / payment / products / charges / employee changes (with old → new values), cancel, Trash, restore | `createdById` |
| `CustomerActivity` | ~1,230 | Customer created, name / phone / address updated, assigned / reassigned / unassigned, deactivated / reactivated, note added, WhatsApp consent recorded, Trash, restore | `createdById` |
| `ProductActivity` | ~60 | Product created, price changed, stock updated (old → new) | `createdById` |
| `AuditLog` | ~350 + growing | Downloads (36A/36B), sign-ins and account changes (36C), deletes / restores / permanent deletes, WhatsApp admin actions (resend, resume, switches, template refresh, resolve) | `userId` |

**Left out on purpose (they would show the same action twice):**
- `StockHistory`: stock moves from orders, already shown as the order event.
- `DeliveryTracking`: the same as the "Delivery status changed" order events.
- `Payment`: the same as "Payment added / reversed".
- Notes: the same as "Note added".

**Not an employee action, so not shown:** automatic WhatsApp messages. They stay in WhatsApp Messaging; a staff
*Resend* is shown, from its AuditLog row.

### What the page does (Developer → **Employee Activity**, one new tab)
- **Person:** Everyone, or one employee (deleted accounts included). Everyone = the "all activity" view from section 8.
- **Area filter:**
  - Orders, Customers, Products;
  - Downloads, Sign-in & security, Trash (delete / restore);
  - WhatsApp admin.
- **Result filter** (only downloads and security rows have one; the other activity is always a completed action).
- **Date presets** (Today / Yesterday / 7 days / 30 days / Custom), times in IST, **newest first**, 25 per page.
- Each line shows:
  - the time;
  - who did it;
  - the area;
  - what happened (the stored text, e.g. "Delivery status changed: Shipped → Delivered");
  - the record, as a link to the order, customer or product, or "in Trash" / "permanently deleted".
- A details dialog shows the stored old/new values and metadata. For download and security rows it reuses the 36A/36C details.
- **Name and role at the time:** 36A/36B/36C rows stored them. Order, customer and product activity rows did not,
  so those show the **current** name and role, labelled as such. This can't be recovered for old rows.
- **Export CSV of the filtered list:**
  - made on the server, capped at 10,000 rows;
  - the export itself is recorded in Download History (new type "Activity log", like 36A/36B).
- From an employee's line, a "View activity" link opens the page filtered to that person.

### Effect
- **Database:** no new rows except one Download History row per export. No migration.
- **Speed:**
  - one read-only query that merges the four sources (`UNION ALL`, newest first, page by page) using the
    existing `createdById` / `userId` indexes;
  - fine at today's size (~5,000 rows in total);
  - nothing else in the CRM gets slower: nothing new runs on normal staff actions.
- **Risk:** low. Read-only, and Admin only.

### Not in 36D
- Recording record **views** (who opened which order/customer) or page visits: that is new logging. Decide separately.
- Old/new values for customer edits where the existing text doesn't have them (section 3, "Useful later").
- Activity counts on employee cards; System / Database info; moving WhatsApp Messaging; retention cleanup;
  `findAuditAbout` fix: **36E**.
- The Brave naming idea (section 3), and the 2 pre-existing 500-vs-400 issues.

### Decisions for the owner (recommendation first)
1. **One "Employee Activity" tab** with Person = Everyone or one person (recommended), or two tabs
   (per-employee timeline + all-activity).
2. **Export:** CSV, capped at 10,000 rows, and recorded in Download History (recommended), or no export.
3. **"View activity" link from the Employees page** (Admin only): yes (recommended) or no.

### Testing plan (same as 36A–36C)
- Local only, on a fresh copy of the production backup.
- API and browser suites:
  - every source appears once, with no duplicates;
  - order matches the database;
  - every filter and their combinations;
  - IST times and pagination;
  - links to records;
  - deleted / purged accounts and records;
  - export rows equal the screen's filtered list, and the export is recorded once;
  - Admin-only access (Manager / Employee / logged out refused);
  - WhatsApp data identical before and after.
- 36A / 36B / 36C suites re-run as regression.
- Then a backup and your separate GO before any commit or push.

## 14. Phase 36D: completion record (2026-12-19)

**Status: Approved for production by the owner 2026-12-19.** Backup first: `pashuseva-full-2026-12-19_1030IST-prePhase36D.dump`
(SHA256 `c8f379bc…3c1157b2`). The restore test was identical to production on all 36 checks.

**Deployed** 2026-12-19:
- Commit `e4e4f1b` pushed 10:31:42 IST, with doc commits `e796b40`, `cbe3e88`, `7f6bd58`.
- Vercel was live at 10:32:12: the bundle has `EmployeeActivity` and "View activity".
- Render restarted ~10:33:37 (template refresh time). No migration.

Read-only check 10:35 IST, the same as before the push:
- 35 migrations / 0 failed;
- Order 595, Customer 534, Payment 186, User 48;
- AuditLog: 344 older + 10 DOWNLOAD + 1 SECURITY rows;
- activity rows: Order 3,086, Customer 1,232, Product 59 (timeline total 4,732);
- WhatsApp switches ON/ON; outbound 155, max id 155: DELIVERED 20, READ 6, SENT 5, SKIPPED 124;
- 20 templates APPROVED.

**Production Verified 11:00 IST:** the owner's Export CSV is Download History row #356:
- "Downloaded activity log (CSV)", SUCCESS, Administrator / Admin, IP 122.176.71.131;
- 4,732 rows (= every activity row at the time, not cut), 814 KB, 0.9 s;
- filters: all dates, everyone, all areas, all results.

No other new rows. WhatsApp switches ON/ON, outbound 155, migrations 35.

The owner's decisions (2026-12-18), all as recommended:
1. One **Employee Activity** tab (Person = Everyone or one person).
2. CSV export of the filtered list, ≤ 10,000 rows, each export recorded in Download History.
3. A **View activity** link for Admins on the Employees page.

**No migration, no new logging** (only the export's own Download History row), **no WhatsApp change**.

### What was built

| Part | Files |
|---|---|
| Read-only timeline: one `UNION ALL` query over `OrderActivity`, `CustomerActivity`, `ProductActivity`, `AuditLog`. Newest first, filters (person, area, result, dates), 25 per page. Records resolved to order number / customer / product / employee with their state (active, in Trash, permanently deleted) and a link while they exist | `backend/src/services/activity.service.ts` (new) |
| CSV (11 columns, times in IST, BOM for Excel, every cell quoted, formula-like text neutralised with a leading apostrophe), capped at 10,000 newest rows; `X-Total-Count` tells the page when it was cut | `backend/src/services/activityExport.ts` (new) |
| `GET /api/developer/activity`, `GET /api/developer/activity/export` (Admin only, like all of Developer). The export records **Download History type "Activity log" (CSV)**: SUCCESS, or FAILED if the file could not be made. A failed record never blocks the file | `developer.controller.ts`, `routes/api/developer.ts`, `schemas/developer.schema.ts`, `downloadLog.service.ts` (new type) |
| Developer → **Employee Activity** tab: presets (default Last 30 days), Person / Area / Result, table, details dialog, Export CSV, `?userId=` in the address | `frontend/src/pages/developer/EmployeeActivity.tsx`, `components/developer/Activity*.tsx`, `lib/developer.ts`, `DeveloperLayout.tsx`, `App.tsx` |
| Employees page: **View activity** (Admin only) on every account row. Nothing else on the page changed | `frontend/src/pages/Employees.tsx` |
| Download History shows "Activity log · CSV" with its settings (period, person, area, result) and a type filter | `frontend/src/lib/developer.ts` |

Details worth knowing:
- **Areas:**
  - Orders, Customers, Products;
  - Downloads, Sign-in & security;
  - Trash (delete / restore / permanent delete rows);
  - WhatsApp admin (resend, resume, switches, template refresh, resolve);
  - Other (none today).
- **Person:** what that person did, plus failed sign-in attempts on their own account (nobody was signed in).
- **Result:** only download and security rows have one; every other row is a completed action, shown as Success.
- **Role "(current)":** order, customer and product activity never stored the role at the time, so the current role
  is shown and marked. Download and security rows show the name and role at the time.
- **Privacy:** for a **permanently deleted customer**, the old details (e.g. phone numbers in "Phone numbers updated",
  the stored customer name on Trash rows) are **not shown** on screen or in the CSV. A note says so.
- **Found (pre-existing, not changed):** permanent customer deletion anonymises the customer, but keeps their old
  values inside `CustomerActivity.metadata` (phone / address / name changes) and the customer name in older Trash
  `AuditLog` rows. 36D hides them. Scrubbing them in the database is an owner decision (data-retention fix,
  e.g. in 36E).

Performance (local): the list in about 7 ms and a 10,000-row export in about 0.1 s, with ~10,700 rows.

### Tests (local only: fresh copies of the `e_prod` production-backup restore, dropped afterwards)

| Suite | Result |
|---|---|
| **New:** 36D API. Access 5 (Manager / Employee / logged out refused, refused exports not recorded, Employees list unchanged). Completeness 12 (total and each area equal the database, every page walked: no duplicates, nothing missing, newest first). Filters 12. Content 13 (old → new values, record links and states, purged-customer hiding, role at the time vs current, no password text). Export 18 (rows = filtered list, IST, BOM, formula safety, recorded once with settings, 10,000 cap marked as cut, failing record never blocks, invalid → 400). Read-only + WhatsApp 2 | **62 / 62** |
| **New:** 36D browser: Employees link 4, Employee Activity page 14, export + Download History 7, access 3, mobile 2 | **30 / 30** |
| Regression: 36A API / browser | 36 / 36 · 20 / 20 |
| Regression: 36B API / browser | 26 / 26 · 18 / 18 |
| Regression: 36B extended API / browser | 92 / 92 · 39 / 39 |
| Regression: 36C API / browser | 103 / 103 · 32 / 32 |

tsc (both sides), vite build and eslint on all changed files are clean (one existing warning in `Employees.tsx`,
not from 36D). No invisible characters. No requests outside localhost. WhatsApp data identical before and after.

Test-side mistakes fixed (not app bugs):
- The test took the newest sign-in instead of the admin's.
- `fetch().text()` drops the BOM.
- After "back", the page is on its default period, so the file was compared with the screen's count.

Polish during testing: a first value with nothing before now shows as just the value, not "— → value".


---

## 15. Phase 36F: Active Users & Sign-in Sessions (plan only, for the owner's review, 2026-12-19)

**Status: Plan reviewed by the owner 2026-12-19; all 5 decisions accepted as recommended (see "Owner's decisions" below). Building NOT approved. Build only after 36E is completed and approved, and after a separate 36F approval. No code, commit, push or deploy.**
Comes **after 36E**. Source: the owner's pasted "Currently Active Users / Session Monitoring" proposal,
changed to the approach agreed on 2026-12-19: no separate heartbeat, "last seen" only from real use.

### Goal

The Admin can see who is using the CRM right now, on which device, and can sign out one device
(or all of one person's devices). Every forced sign-out is recorded in Security & Login History.

### How sign-in works today (checked in the code, 2026-12-19)

- Sign-in sets a cookie (`crm_session`) holding a signed token that lasts **7 days**
  (`backend/src/utils/jwt.ts`). The CRM keeps **no list of sign-ins**, so it cannot show who is
  signed in and cannot sign out one device.
- Every request already reads the user and their permissions from the database
  (`backend/src/middleware/authenticate.ts`). Suspend, deactivate and delete already lock a person
  out on their next click. That stays.
- **Sign out** only removes the cookie in that browser. The token itself stays valid until it expires.
- **Changing or resetting a password does not sign out other devices today** (`auth.service.ts`).
  36F can fix this (decision 2).
- When a request gets "Not authenticated", the website already sends the person to the sign-in page
  (`frontend/src/lib/queryClient.ts`). A forced sign-out uses this, with no new screen.

### What changes

**1. New table `Session`, one row per signed-in browser (the only database change)**

| Column | Meaning |
|---|---|
| `id` | Random id (UUID), also put inside the sign-in token |
| `userId` | Whose sign-in |
| `createdAt` | Signed in at |
| `lastSeenAt` | Last real request (updated at most once a minute) |
| `expiresAt` | Sign-in time + 7 days (same as now) |
| `ip`, `userAgent` | At sign-in (same way as 36C: left-most forwarded IP, text clipped) |
| `lastIp` | IP of the latest request, if different |
| `revokedAt`, `revokedById`, `revokeReason` | Set when ended: `LOGOUT`, `ADMIN`, `PASSWORD_CHANGED`, `ACCOUNT_BLOCKED` |

Indexes: `userId`, `lastSeenAt`. The migration only **adds** a table. No existing table or row changes.
Several tabs in the same browser share one cookie, so they count as **one** device.

**2. Sign-in, sign-out and the check on every request**

- **Sign in:** create a Session row and put its id in the token. Expiry stays 7 days.
- **Sign out:** mark that row ended (`LOGOUT`), then remove the cookie as now.
- **Every request:** the existing user + permissions lookups gain a third lookup of the Session row
  by its id, **run at the same time** (`Promise.all`), so the wait does not grow, about 1–3 ms.
  Rejected (same "Not authenticated" as now) if the row is ended or expired.
- **Last seen:** only if `lastSeenAt` is more than 60 seconds old, one small update, **not awaited**
  (the page does not wait for it; a failure is only logged, as with all 36A–36D logging).
- **No heartbeat.** An open tab nobody uses makes no requests, so it turns Idle and then Offline.
  It also does not keep the Neon database awake.

**3. Sign-ins from before the release (decision 1)**

Recommended: **nobody has to sign in again.** A token without a session id is still accepted. On its
first request after the release, the CRM creates a Session row for it ("Signed in before tracking
started", sign-in time taken from the token), and quietly gives the browser a new cookie with the
session id and the **same** expiry. After one click, every device shows on the page and can be signed out.

**4. Admin page: Developer → Active Users (new tab, Admin only)**

- Table: employee, role, device (browser + system, same naming as Security & Login), IP, signed in at,
  last activity, status.
- Status, from the last real request:
  - **Active:** in the last 5 minutes.
  - **Idle:** 5–30 minutes ago.
  - **Offline:** more than 30 minutes ago, still signed in.
  - **Signed out / Ended:** shown only with the "Include ended" filter.
- Filters: status, employee. Default: everyone not ended, newest activity first, 25 per page.
- Refreshes every 60 seconds **only while this page is open and the tab is visible**, plus a Refresh button.
- Buttons:
  - **Sign out this device** on each row.
  - **Sign out all devices** for one person.
  - Both ask for confirmation.
  - Your own current device has no button (use the normal Sign out).
- The signed-out person's next click takes them to the sign-in page. Unsaved typing on an open form is lost.
- Overview: a new "Active now" count card.
- Employees page: none (the 36D "View activity" link stays as it is).

**5. Security & Login History (36C) gets new events**

- `SESSION_REVOKED`: "Signed out by Admin". Records who did it, whose device, the device/IP and
  "one device" or "all devices".
- `LOGOUT`: "Signed out" (decision 4).
- Both appear automatically in Employee Activity (36D), area Security.
- Never stored: the token, cookie or session id.

**6. Clean-up**

Rows that ended or expired more than **30 days** ago are deleted once a day. The job runs in the backend
alongside the existing Trash purge, with its own interval. Nothing else is deleted.

### Effect

- **Storage:** one row per signed-in browser, about 300 bytes each. With 48 staff and 1–3 browsers each,
  plus 30 days of ended rows, that's a few thousand rows at most, **well under 1 MB**. Rows are updated
  in place, so they do not grow with use.
- **Speed for staff:** the session check runs at the same time as the existing checks, so it adds no wait.
  At most one small write per minute per active person. Pages, orders and WhatsApp are unchanged.
- **Neon compute:** no heartbeat, so idle or forgotten tabs add nothing. Writes happen only while someone
  is actually working, when the database is already awake for their requests. The Active Users page polls
  only while an Admin has it open.
- **Render restarts:** no effect. Sessions are in the database, not in the server's memory.

### Not in 36F

- No heartbeat and no "tab open but unused" tracking.
- No location lookup from the IP (that would need an outside service).
- No limit on how many devices a person can use at once.
- No change to the 7-day sign-in length.
- No WhatsApp changes.
- The Brave naming idea stays a later idea (section 3).

### Decisions for the owner (recommendation first)

1. **Old sign-ins at release:** (a) **Recommended:** upgraded on their next click, nobody signs in again
   (section 3 above). (b) Everyone signs in once more after release.
2. **Password changed or reset → sign out other devices:** (a) **Recommended: yes.** Changing your own
   password keeps the device you're on. A reset (forgot password) signs out all devices. (b) No, as today.
3. **Suspend / deactivate / delete:** also mark that person's sessions ended (`ACCOUNT_BLOCKED`) so the page
   is accurate. They are already locked out today, so this changes nothing for staff. Recommended: yes.
4. **Record normal "Signed out" in Security & Login:** (a) **Recommended: yes.** A few rows a day; it shows
   when someone left. (b) No, record only forced sign-outs.
5. **Time limits:** Active 5 min / Idle 30 min / clean-up 30 days. Recommended as written; easy to change later.

### Owner's decisions (2026-12-19)

| # | Decision |
|---|---|
| 1 | Existing sign-ins are upgraded on their next request. Nobody is forced to sign in again |
| 2 | A password change or reset ends the other devices' sessions. On your own password change, the current device stays signed in |
| 3 | Suspend, deactivate and delete end all of that person's sessions |
| 4 | Normal sign-outs are recorded in Security & Login |
| 5 | Active up to 5 min, Idle 5–30 min, clean-up after 30 days |

**Owner's point to verify: every password reset path must end sessions the same way, including one started by an Admin.**
Checked in the code 2026-12-19:
- An Admin **cannot** reset or set a password today. The Employee edit form has no password field; a password is
  only set when the account is created.
- Today the password changes in only three places:
  - forgot-password reset (`authService.resetPassword`);
  - your own change (`authService.changePassword`);
  - permanent delete, which writes an unusable random value (`userRepository.permanentDelete`).
- Rule for building: ending the sessions goes in **one shared place** that every password write must pass through
  (next to `userRepository.updatePasswordHash`). Then any future path, including an Admin reset if one is ever added,
  ends sessions the same way.
- Only "your own change" keeps the current device.
- A test checks that no other code writes `passwordHash` directly.

### Testing plan (same as 36A–36D, local only)

- Run the migration first on a fresh Docker copy of the **latest production backup restore**. Check:
  - every table's count and contents unchanged;
  - the migration count goes from 35 to 36;
  - WhatsApp data identical.
- API tests:
  - sign in creates a row;
  - sign out ends it, and the old cookie is then rejected;
  - an Admin signs out one device: that browser is rejected, the person's other browser still works;
  - an Admin signs out all devices;
  - an expired row is rejected;
  - an old token (no session id) is accepted and upgraded with the same expiry;
  - "last seen" is written at most once a minute (count the writes);
  - password change and reset behave as decided: own change keeps only the current device; a reset (and any Admin-started reset) ends all devices; a search confirms no code writes `passwordHash` outside the shared place;
  - Security rows contain no token, cookie or session id;
  - non-Admins get 403 on every new address;
  - clean-up deletes only rows that ended or expired more than 30 days ago.
- Speed: time the request check before and after on the local copy (target: no visible change).
- Browser tests (Playwright, two browsers at once):
  - Active → Idle → Offline labels (with a faked clock);
  - Sign out this device: the other browser is sent to sign-in on its next click;
  - filters and paging;
  - no buttons on your own current device;
  - the Overview card;
  - the new events show in Security & Login and Employee Activity.
- Full regression: 36A–36D suites, plus the ext suite.
- Rollback: the change only adds a table. Old code ignores the extra id in the token, so rolling back the code
  (Render/Vercel redeploy of the previous commit) keeps everyone signed in. The empty table can be left in place.

**Before deploying (later, with separate approval):** fresh production backup + restore check, as for 36C/36D.

---

## 16. Phase 36E: WhatsApp page move, System & Database information, Trash detail fix, log clean-up (plan, for the owner's review, 2026-12-19)

**Status: Approved for building 2026-12-19 with all 4 recommendations; built and tested locally (section 17). Deployed + Production Verified 2026-12-31, commit `0f46814`.**
Scope from section 8: move the whole WhatsApp Messaging page into Developer, add System Information and
Database & Storage Information, fix `findAuditAbout`, and add the retention clean-up.

### Facts checked (code + read-only production queries, 2026-12-19)

- **WhatsApp page:**
  - Lives at `/settings/messaging`, with its own sidebar group "Settings → WhatsApp Messaging".
  - Shown to anyone with `message:manage`. An Admin always has it (`hasPermission` lets Admins through).
  - **No user holds `message:manage` as a granted permission in production** (0 rows in `UserPermission`),
    so today only Admins see the page.
  - The backend `/api/messaging/*` addresses check `message:manage` on their own and do not change.
  - The page is loaded for every user today (not lazy-loaded in `App.tsx`).
- **`findAuditAbout`** (the history inside an Employee's Trash detail):
  - It searches inside the JSON `meta.userId`. There is no `targetUserId` index.
  - Only **80 rows** use it: Deleted / Permanently Deleted Employee and Manager. All 80 have
    `targetUserId` empty, because they were written before 36A and `user.service` still does not fill it.
  - Total AuditLog: 356 rows (344 older rows, 11 DOWNLOAD, 1 SECURITY). The speed problem is only a future one,
    but the fix is small.
- **Log ages:**
  - Oldest AuditLog row 2026-08-21; DOWNLOAD and SECURITY rows start 2026-12-18.
  - With the agreed retention (2 years for downloads and security), **nothing is due for deletion before
    December 2028.**
- **Database:** 14 MB (PostgreSQL 18.7), latest migration `20261219120000_phase36a_audit_log_columns`
  (35 in total).
  - The Neon console shows 0.17 GB because it also counts Neon's own history and overhead.
  - The page must explain this difference.
- **Already in place:**
  - `/api/health` and `/api/health/warm` (database ping).
  - A GitHub Actions ping every 10 minutes keeps Render and Neon awake.
  - An hourly in-process Trash purge job.

### What changes

**1. WhatsApp Messaging moves to Developer → WhatsApp Messaging** (`/developer/messaging`)

- The **same page, same 4 cards, same buttons**:
  - Sending switches;
  - Queue;
  - Message templates;
  - Needs attention.
- No backend or messaging code changes. The dispatcher, switches, templates and sending behaviour stay exactly as they are.
- `/settings/messaging` redirects to the new address, so bookmarks still work.
- The sidebar "Settings → WhatsApp Messaging" group is removed. Admins reach it through **Developer**.
- The page becomes lazy-loaded, so staff no longer download its code (a small bundle saving).
- Access: decision 1.

**2. Developer → System Information** (new tab, Admin only, read-only)

- **Website (frontend):** the commit it was built from, plus the build time (added at build time).
- **Server (backend):**
  - commit (from Render's `RENDER_GIT_COMMIT`; shown as "unknown" if it is missing);
  - started at and uptime;
  - Node version.
- **Database:**
  - PostgreSQL version;
  - latest migration name and time, and number of migrations;
  - a live database ping in ms.
- **WhatsApp:** order-confirmation and status-update switches ON/OFF, read only, with a link to the WhatsApp tab.
- Each item has a "Copy" button for sharing with a developer.
- No secrets are shown: no tokens, passwords, database address or App secret.

**3. Developer → Database & Storage** (new tab, Admin only, read-only queries)

- Database size and the Free plan limit (1 GB, written in the code), with a note on why Neon's console shows more.
- Per table: rows, data size, index size, total. Sorted by size; the largest first.
- **Log tables:**
  - AuditLog by type: downloads, security, older rows;
  - OrderActivity, CustomerActivity, ProductActivity;
  - WhatsApp messages and status events.
- For each log table: oldest row and retention rule. Rows past the limit: 0 today.
- The queries run only when an Admin opens the tab (exact counts are a few ms at today's size). Nothing runs in the background.

**4. Trash detail fix (`findAuditAbout`)**

- New writes: `user.service` delete, restore and permanently delete also fill `targetUserId`.
- The search uses `targetUserId` with a new index. The Trash detail shows the same entries as before.
- Old rows: decision 2.

**5. Log clean-up (retention)**

- Runs **once a day**, inside the existing hourly Trash purge job.
- Deletes **only** AuditLog rows with module `DOWNLOAD` or `SECURITY` that are **more than 2 years old**.
- Never touches:
  - the older AuditLog rows (Trash and WhatsApp actions);
  - OrderActivity, CustomerActivity or ProductActivity (business history);
  - WhatsApp tables;
  - anything else.
- Each run that deletes something records one AuditLog row ("Log clean-up: N rows").
- First real deletion: not before December 2028. Until then it finds nothing.
- See decision 3.

### Effect

- **Staff:**
  - No change, except that the WhatsApp page code is no longer in their download.
  - The sidebar for Managers and Employees is unchanged (they never saw the WhatsApp item).
- **Admin:**
  - The sidebar loses the "Settings → WhatsApp Messaging" group.
  - Developer gains 3 tabs: WhatsApp Messaging, System Information, Database & Storage.
- **Speed:**
  - No new background work, apart from one daily clean-up query that finds nothing for 2 years.
  - The two new tabs query only when they are opened.
- **Database:**
  - One small migration: the `targetUserId` index, plus the backfill if decision 2 (a) is chosen. Under 50 kB.
  - Nothing else in the schema changes.
- **WhatsApp:** no change to sending. Tests compare all WhatsApp data before and after.

### Not in 36E

- No changes to the WhatsApp settings themselves, the templates or sending.
- No Neon or Render account API (it would need new secrets); the 1 GB limit is a fixed note.
- No error or debug log (section 3, "Don't need").
- No clean-up of any business table.
- No Brave naming (section 3).
- 36F comes after 36E (section 15).

### Decisions for the owner (recommendation first)

1. **Who can open WhatsApp Messaging:**
   - (a) **Recommended:** keep `message:manage`, as today.
     - Admins: Developer → WhatsApp Messaging.
     - A non-Admin who is ever granted the permission sees a Developer item with **only** the WhatsApp tab;
       every other Developer tab stays Admin-only.
     - Nobody holds it today, so nothing changes for anyone, and granting it later still works.
   - (b) Admin only. Remove `message:manage` from the permission picker.
     This is safe today (0 holders), but it removes an option.
2. **Old Trash rows (80) for the fix:**
   - (a) **Recommended:** the migration fills `targetUserId` from `meta.userId` for those 80 rows. One update;
     nothing else in them changes. Afterwards only the indexed search is needed, and 36C/36D benefit too.
   - (b) No change to old rows. The search checks `targetUserId` **or** the old JSON field (slower as the log grows).
3. **Log clean-up:**
   - (a) **Recommended:** build it now, strictly as described (downloads and security only, older than 2 years,
     daily). It does nothing until December 2028.
   - (b) Leave it out. The Database tab still shows the oldest rows, so it can be added before 2028.
4. **Sidebar:** the "Settings" group disappears, because WhatsApp was its only item. Recommended: yes.

### Testing plan (same as 36A–36D, local only)

- Run the migration on a fresh Docker copy of the **latest production backup restore**. Check:
  - every table's count and contents unchanged, except the `targetUserId` of the 80 rows if decision 2 (a);
  - migrations go from 35 to 36.
- WhatsApp: snapshot of the switches, templates, outbox and status events before and after the whole test run:
  identical.
  - The WhatsApp tab's 4 cards work as on the old page.
  - Sending stays off locally; nothing is sent.
- API tests:
  - the system and database addresses are Admin-only (403 otherwise);
  - no secrets in any answer;
  - the Trash detail shows the same entries as before the fix, for every one of the 80 rows;
  - new delete, restore and permanent delete rows fill `targetUserId`;
  - clean-up with a faked clock: deletes only DOWNLOAD/SECURITY rows over 2 years old, and nothing else in
    any table; records one row.
- Browser tests (Playwright):
  - `/settings/messaging` redirects;
  - Admin sidebar and Developer tabs;
  - a Manager sees no Developer item (or only the WhatsApp tab after being granted the permission, if decision 1 (a));
  - System and Database tabs fill in;
  - Copy buttons;
  - no sideways overflow at 390 px;
  - the staff bundle no longer contains the WhatsApp page.
- Full regression: 36A–36D suites, plus the ext suite.
- Rollback:
  - The migration only adds an index (and fills 80 empty fields).
  - Rolling back the code restores the old page address.
  - Old code ignores the filled field.

**Before deploying (later, with separate approval):** a fresh production backup and restore check, as for 36C/36D.

---

## 17. Phase 36E: completion record (built and tested locally 2026-12-19; deployed 2026-12-31)

**Status: Built and tested locally 2026-12-19. Deployed 2026-12-31 ~10:37 IST, commit `0f46814` (see "Deployment" at the end of this section).** The owner
approved building with all 4 recommendations (section 16):
1. WhatsApp access stays `message:manage`.
2. Fill `targetUserId` on the 80 old Trash rows.
3. Daily clean-up of download/security rows older than 2 years.
4. Remove the Settings group from the sidebar.

### What was built

**Backend**
- **Migration** `20261220120000_phase36e_audit_target_user_index` (the only schema change):
  - Index `AuditLog_targetUserId_idx`.
  - One `UPDATE` that fills `targetUserId` from `meta.userId` on the older Employee/Manager Trash rows only
    (module null; actions Deleted / Restored / Permanently Deleted Employee or Manager). No other column or row changes.
- `user.service` delete / restore / permanently delete also write `targetUserId` (`auditLogRepository.create` gained
  an optional `targetUserId`). `meta` is unchanged.
- `userRepository.findAuditAbout` searches `targetUserId = id AND module IS NULL`. Same rows as before; the
  download/security rows that also target a person stay out, as before.
- New `services/logRetention.service.ts`:
  - Deletes only AuditLog `DOWNLOAD`/`SECURITY` rows older than 2 calendar years.
  - Records one "Log clean-up" row (module null, actor System) when it deletes something.
  - Runs once a day from the existing hourly Trash purge job; the first check is at server start (kept in memory only).
- New `services/systemInfo.service.ts`, read-only, SELECTs only, no secrets:
  - `GET /developer/system`: Render commit/branch env (null if missing), start time, uptime, Node version,
    PostgreSQL version, ping ms, migrations, latest migration, WhatsApp switches.
    The switches are read with a plain SELECT, not `ensureRow`.
  - `GET /developer/database`: database size, 1 GB Free-plan note, exact rows and sizes per table, log ages and rules,
    rows past the limit, last clean-up check.
  - Both are Admin-only (existing `requireRole('ADMIN')` on `/developer`).

**Frontend**
- WhatsApp Messaging moved to `/developer/messaging`:
  - The same `MessagingSettings` page, now lazy-loaded (its own 15.9 kB chunk; no longer in every user's bundle).
  - `/settings/messaging` redirects there, keeping `?query#hash`.
  - The route keeps `RequirePermission message:manage`. Every other Developer route is wrapped in `RequireRole ADMIN`.
  - `DeveloperLayout` shows a non-Admin with `message:manage` only the WhatsApp tab, sends `/developer` there,
    and shows "no access" to everyone else.
- Sidebar:
  - The "Settings → WhatsApp Messaging" group is removed.
  - Admins use Developer.
  - A non-Admin with `message:manage` gets a Developer item that links to the WhatsApp tab.
- New tabs, lazy-loaded:
  - **System Information**: 4 cards, Refresh, "Copy all" (one copy button for the whole page instead of one per item).
  - **Database & Storage**: size bar, Neon console note, logs table with rules, clean-up status, all tables.
- Frontend build info via `vite.config.ts` `define` (`VERCEL_GIT_COMMIT_SHA`, build time).
- Text-only updates: permission picker hint and comments now say "Developer → WhatsApp Messaging".

**Unchanged:**
- No messaging backend file was touched: dispatcher, switches, templates and sending stay exactly as they were.
- No business table changes.
- No 36F, Brave, purged-customer scrub or 500-vs-400 fixes.

### Tests (local only: `e36_prod` = restore of `pashuseva-full-2026-12-19_1030IST-prePhase36D.dump`, plus fresh copies per suite)

| Suite | Result |
|---|---|
| Migration on the restored copy | 29 table fingerprints identical except AuditLog. AuditLog identical with `targetUserId` left out. Exactly 80 rows filled, all equal to `meta.userId`. Migrations 35 → 36. `prisma migrate diff`: no drift |
| 36E API | **72 / 72** |
| 36E browser (Playwright) | **64 / 64** |
| Regression: 36A API / browser | 36 / 36 · 20 / 20 |
| Regression: 36B API / browser | 26 / 26 · 18 / 18 |
| Regression: 36B extended API / browser | 92 / 92 · 39 / 39 |
| Regression: 36C API / browser | 103 / 103 · 32 / 32 |
| Regression: 36D API / browser | 62 / 62 · 30 / 30 |

**36E API test:**
- Migration and index use.
- Old vs new Trash search give the same rows for all 40 employees.
- A live create → status changes → Trash → restore → Trash → permanently delete flow:
  - all 4 rows fill `targetUserId`;
  - the Trash detail list is the same as the old JSON search;
  - the security rows stay out.
- System and Database answers:
  - values match the database;
  - exact counts for every table;
  - no secrets;
  - Manager/Employee 403, signed out 401;
  - every table identical after 8 calls (read-only).
- Clean-up (real function):
  - deletes only a 3-year-old download and a 2-year-1-day-old security row;
  - keeps rows just under 2 years, old module-null rows, other modules and old order history;
  - records one row, and a second run records nothing;
  - with a faked clock of 2029-06-01 it deletes only download/security rows, and everything else is identical;
  - the once-a-day guard works.
- WhatsApp data (messages, status events, templates, switches) identical.

**36E browser test:**
- Admin sidebar: no Settings group.
- Redirect, the 4 WhatsApp cards, 7 tabs.
- System and Database tabs, Copy all.
- Manager: no access to anything in Developer.
- Manager granted `message:manage`: only the WhatsApp tab; the other tabs are still blocked.
- 390 px: no sideways scroll.
- Bundle split.
- No page errors and no outside requests.

**Intended change in an old test:** the 36A browser check "Admin sidebar: Settings → WhatsApp Messaging unchanged"
failed as expected (decision 4). It now checks that the item is gone, and 36A passes 20/20.
Test-side mistakes fixed (not app bugs):
- An Admin must pick a Manager when creating an Employee.
- Permanent delete needs `{confirm:'DELETE'}`.
- ts-node is in the root `node_modules`.
- The clean-up runner needs a JWT_SECRET.
- Table-row text has no spaces between cells.

Checks: tsc (both sides), vite build and eslint on all changed files are clean. One existing warning in
`MessagingSettings.tsx` (fast-refresh, line 42) was already there. No invisible characters.

### Before deploying (needs the owner's separate approval)
- Fresh production backup, then restore check, as for 36C/36D.
- After deploy:
  - Render applies the migration on start;
  - read-only check of the 80 rows, the index and that WhatsApp is unchanged;
  - the owner opens Developer → WhatsApp Messaging, System Information and Database & Storage.
- The System Information commits should show real values on Vercel/Render. Locally they show "Unknown".

### Deployment (2026-12-31)

The owner approved: "Yes, start Phase 36E deployment with fresh backup first".
1. **Backup** 10:29 IST: `D:\pashuseva\backups\pashuseva-full-2026-12-31_1029IST-prePhase36E.dump`
   (512,832 bytes, SHA256 `69dfbadf6bfcb096f3f088b9cd90091d772ce8db353b506cb364a8f80c3a5cc6`, `.RESTORE.txt` alongside).
   Production then: 35 migrations; 80 Trash rows with `meta.userId`, all with empty `targetUserId`; Order 666, Customer 594,
   OutboundMessage 300, AuditLog 453; switches ON/ON.
2. **Restore check:** restored locally, 0 errors; all 29 tables identical to production (row count + content md5).
3. **Migration rehearsal** on a copy: 36 migrations, index present, 80/80 rows filled (15 → 95 rows with `targetUserId`),
   every other AuditLog column and every other table unchanged, `migrate diff` = no drift.
4. **Build check** with the language-toggle files set aside: backend tsc, frontend tsc, vite build all clean.
5. **Commit** `0f46814` (36E files + docs only; language toggle and `PHASE30_TODO.md` not included), pushed with doc commits
   `515cfb9`, `72d76f8`. Vercel live ~10:36 IST, Render ~10:37 IST.
6. **Read-only production check** after deploy: 36 migrations / 0 failed, last = `20261220120000_phase36e_audit_target_user_index`;
   index `AuditLog_targetUserId_idx` present; 80/80 Trash rows have `targetUserId` = `meta.userId`; AuditLog content equals
   the local rehearsal result exactly; the other 27 tables unchanged; `MessageTemplateStatus` only got a new `checkedAt`
   (template refresh at Render start, 10:37 IST; all 20 still APPROVED); switches ON/ON.
7. **Production Verified** 2026-12-31: the owner confirmed System Information shows `0f46814` and all 3 tabs
   (System Information, Database & Storage, WhatsApp) work.

---

## 18. Phase 36F: build plan (for the owner's review, 2026-12-31)

**Status: Approved for building 2026-12-31 with all recommendations (Gap 1 (a) `User.devicesSignedOutAt`; rejected sign-ups also end sessions). Built and tested locally 2026-12-31 (section 19). Deployed + Production Verified 2026-12-31, commit `ff29330`.**
It follows section 15 and the owner's 5 decisions there. This section lists the exact changes, two gaps found while
reading the code (with a recommendation each), and the tests.

### Checked in the code (2026-12-31)

- `utils/jwt.ts`: the token holds only `sub` (user id) and `role`; 7 days; cookie `crm_session`, `maxAge` 7 days.
- `middleware/authenticate.ts`: per request, the user and their permissions are read at the same time (`Promise.all`).
  Deleted users are already excluded (`findById` → `deletedAt: null`).
- `POST /auth/logout` does **not** go through `authenticate`: it only clears the cookie.
- The password is written in only 3 places: `authService.resetPassword` and `authService.changePassword` (both through
  `userRepository.updatePasswordHash`) and `userRepository.permanentDelete` (random value). Account creation and signup
  set the first password (no sessions exist yet).
- Status changes: `userService.updateStatus` (active/inactive), `suspend`, `reject`, `delete`, `permanentlyDelete`.
  A Manager can suspend their own Employees.
- The 36E daily clean-up job (`logRetention.service.ts`) already runs once a day from the hourly Trash job.

### Two gaps found, with a recommendation each

**Gap 1: old sign-ins (from before the release) could survive "sign out all devices".**
An old sign-in has no Session row until its browser makes its first request after the release. If, before that, the
person's password is changed or reset, their account is suspended, or an Admin presses "Sign out all devices", there is
no row to end. The old token would then be upgraded on its next click and keep working, for up to 7 days after release.
- **(a) Recommended:** add one empty, nullable column `User.devicesSignedOutAt`, set whenever all of a person's devices
  are signed out. An old token signed in before that time is refused. It costs nothing extra per request, because the
  User row is already read. This adds a column to an existing table: no existing value changes, and old code ignores it.
- (b) No column: accept the gap for the first 7 days after release.

**Gap 2: two requests at the same moment from one old sign-in.**
On page load the CRM sends several requests at once (`/auth/me`, the dashboard, …). For an old token they would each
create a Session row, so one browser would appear as 2–3 devices, and signing out one row would not stop the others.
- **Fix (no decision needed):** an old token's Session id is computed from the token itself (a keyed hash, not the token),
  so every parallel request finds or creates **the same** row. A row that was signed out stays signed out even if the
  original old cookie is used again.

**Small point (recommendation, no new decision):** a **rejected** sign-up request also ends that person's sessions
(`ACCOUNT_BLOCKED`), the same as decision 3. Today they are already refused on their next click; this only keeps the
Active Users page accurate.

### Changes, file by file

**Database (one migration)**
- New table `Session` (section 15, item 1): `id` (UUID), `userId`, `createdAt`, `lastSeenAt`, `expiresAt`, `ip`,
  `userAgent`, `lastIp`, `revokedAt`, `revokedById`, `revokeReason` (`LOGOUT` / `ADMIN` / `PASSWORD_CHANGED` /
  `ACCOUNT_BLOCKED`), `legacy` (true = "signed in before tracking started"). Indexes `userId`, `lastSeenAt`.
- If Gap 1 (a) is chosen: `User.devicesSignedOutAt` (nullable, empty for everyone).

**Backend**
- `utils/jwt.ts`: the token gains `sid` (the Session id). A helper signs a token with a given expiry (needed for the
  old-token upgrade, which keeps the same expiry); the cookie `maxAge` matches it.
- New `repositories/session.repository.ts` and `services/session.service.ts`:
  - `start` (sign-in), `end(sessionId, reason, byUserId)`, `endAllForUser(userId, reason, byUserId, keepSessionId?)`,
    `touch` (last seen), `upgradeLegacy`, `listActive` (Admin page), clean-up.
  - `endAllForUser` is the **one shared place** for "sign out everywhere". It also sets `User.devicesSignedOutAt` (Gap 1).
- `repositories/user.repository.ts`: `updatePasswordHash(id, hash, { keepSessionId })` becomes the only password write
  and always calls `endAllForUser(.., 'PASSWORD_CHANGED', ..)`. Your own change passes your current session (kept);
  a forgot-password reset passes nothing (all devices end). `permanentDelete` also ends all sessions.
- `middleware/authenticate.ts`:
  - The Session row is read **at the same time** as the user and permissions (3 lookups in `Promise.all`).
  - Refused ("Not authenticated", as today) if the row is ended, expired, or belongs to another user.
  - Token without `sid`: upgraded (Gap 2 id; signed-in time and expiry from the token; same expiry), refused if signed in
    before `User.devicesSignedOutAt` (Gap 1). The new cookie is set on that response.
  - `lastSeenAt` / `lastIp`: updated only if more than 60 s old, not awaited; a failure is only logged.
  - `req.user` gains `sessionId` (to mark "this device" and keep it on your own password change).
- `controllers/auth.controller.ts`:
  - Login: start a Session, put its id in the token.
  - Logout: reads the cookie itself (the route stays open). If valid: end the row (`LOGOUT`) and record "Signed out"
    in Security & Login. If not valid: just clear the cookie, as now, with no row.
  - Change password / reset password: go through the shared place above.
- `services/user.service.ts`: `updateStatus` (to inactive), `suspend`, `reject`, `delete`, `permanentlyDelete` call
  `endAllForUser(.., 'ACCOUNT_BLOCKED', actingUser)`. Restore and reactivate do not create sessions (the person signs in).
- `services/securityLog.service.ts`: new events `LOGOUT` ("Signed out") and `SESSION_REVOKED` ("Signed out by Admin",
  meta: one device / all devices, device and IP of the ended sign-in). Never the token, cookie or session id. These show
  in Security & Login and in Employee Activity (36D) automatically, and fall under the 36E 2-year clean-up.
- `services/logRetention.service.ts` (36E daily job): also deletes Session rows ended or expired more than 30 days ago.
- Developer API (Admin only, same guard as the other tabs):
  - `GET /developer/sessions` (status, employee, include ended, page);
  - `POST /developer/sessions/:id/revoke`;
  - `POST /developer/users/:id/revoke-sessions` (all devices);
  - the Overview summary gains an "Active now" count.
  - Your own current device cannot be revoked here (400; use Sign out).

**Frontend**
- New `pages/developer/ActiveUsers.tsx` (lazy-loaded), tab "Active Users" (Admin only) in `DeveloperLayout.tsx`:
  - table with employee, role, device, IP, signed in, last activity, status (Active / Idle / Offline / Signed out);
  - filters, 25 per page;
  - refreshes every 60 s only while the page is open and visible, plus a Refresh button;
  - "Sign out this device" and "Sign out all devices" with confirmation;
  - "This device" label and no button on your own current sign-in.
- Device names: the same naming as Security & Login (from the 36C helper, reused, not copied).
- `DeveloperOverview.tsx`: "Active now" card.
- `SecurityHistory.tsx` / Employee Activity: labels for the 2 new events.
- No change for staff: no new screen; a signed-out browser goes to sign-in on its next click (existing behaviour).

**Not touched:** WhatsApp (sending, queue, templates, consent), orders, customers, the 7-day sign-in length.

### Tests (local only, on a Docker copy of a fresh production backup)

1. Migration on the restore: every table's count and content unchanged; 36 → 37 migrations; no drift; WhatsApp identical.
2. New API suite (section 15 list), plus:
   - parallel first requests from one old token create **one** row (Gap 2);
   - an old token signed in before "sign out all devices" / password change / suspend is refused (Gap 1);
   - a revoked upgraded row stays revoked when the original old cookie is used again;
   - a Manager suspending their Employee ends that Employee's sessions;
   - a search test: no code writes `passwordHash` except the shared place and account creation.
3. Speed: time the per-request check before and after (target: no visible change).
4. Browser (Playwright, two browsers at once): statuses with a faked clock; sign out one device / all; filters and
   paging; no button on your own device; Overview card; new events in Security & Login and Employee Activity.
5. Full regression: 36A–36E suites, the 36B ext suite, the language toggle suites, and the Phase 32 WhatsApp suites
   (sign-in changes touch every test's login).

### Effect on production at release

- Nobody is signed out (decision 1): every open browser gets its Session row on its next click.
- The Active Users page fills up as people use the CRM; browsers not used since the release do not show until used.
- Rollback: revert the commit. Old code ignores `sid` in the token, so everyone stays signed in. The new table (and
  column) can stay.

### Decisions needed before building

1. Gap 1: (a) add `User.devicesSignedOutAt` (**recommended**), or (b) accept the 7-day gap.
2. Rejected sign-up requests also end sessions: yes (**recommended**) / no.
3. Approve building 36F as planned here (build and test locally only; deploying needs a separate approval).

---

## 19. Phase 36F: completion record (built and tested locally 2026-12-31; deployed + production verified 2026-12-31, commit `ff29330`)

**Status: Built and tested locally 2026-12-31. Deployed 2026-12-31 ~14:13 IST, commit `ff29330`; Production Verified 15:06 IST
(see "Deployment" at the end of this section).** Owner's approval
(2026-12-31): all three decisions in section 18, local build only, no commit / push / deploy / production migration /
WhatsApp setting change.

### What was built

**Database: migration `20261231120000_phase36f_sessions` (additive only)**
- New empty table `Session` (id, userId, createdAt, lastSeenAt, expiresAt, ip, userAgent, lastIp, legacy, revokedAt,
  revokedById, revokeReason); indexes `userId`, `lastSeenAt`; foreign keys to User (cascade / set null).
- New empty nullable column `User.devicesSignedOutAt`.
- Tested on a restore of the 2026-12-31 11:07 production backup: 36 → 37 migrations, no drift; every table's content
  unchanged (User rows identical apart from the new empty column; Session empty).

**Backend**
- `repositories/session.repository.ts` (new): the one place that ends sessions (`end`, `endAllForUser`,
  `endAllForUserOps` for use inside a transaction; also sets `devicesSignedOutAt`); old-token row id = keyed hash of the
  token (`legacySessionId`); `findOrCreateLegacy` (INSERT … ON CONFLICT DO NOTHING, so parallel requests share one row);
  `touch`; clean-up. Expired rows are not counted or changed when signing out all devices.
- `utils/jwt.ts`: token carries `sid`; signed with an explicit expiry (`SESSION_TTL_MS` = 7 days, unchanged); cookie
  `maxAge` ends with the token.
- `middleware/authenticate.ts`: Session lookup added to the existing `Promise.all`; refused if ended, expired, missing
  or another user's; pre-36F token upgraded once (same expiry, new cookie) unless issued before `devicesSignedOutAt`;
  `lastSeenAt` / `lastIp` written at most once a minute, not awaited; `req.user.sessionId`.
- `services/auth.service.ts` + `controllers/auth.controller.ts`: sign-in creates the row; sign-out ends it and records
  "Signed out"; own password change keeps the current device; forgot-password reset ends every device; both record
  `devicesSignedOut` in the security row.
- `repositories/user.repository.ts`: `updatePasswordHash` is the only password write and always ends sessions in the same
  transaction; `permanentDelete` also ends sessions in its transaction.
- `services/user.service.ts`: deactivate, suspend (also by a Manager), reject, delete end all sessions (`ACCOUNT_BLOCKED`).
- `services/securityLog.service.ts`: events `LOGOUT` ("Signed out") and `SESSION_REVOKED` ("Signed out by Admin");
  `developer.service.ts`: both in the "Sign-ins" filter group; `schemas/developer.schema.ts`: filters + sessions query.
- `services/activeUsers.service.ts` (new) + `developer.controller.ts` + `routes/api/developer.ts` (Admin only):
  `GET /developer/sessions`, `GET /developer/sessions/people`, `POST /developer/sessions/:id/revoke`,
  `POST /developer/users/:id/revoke-sessions`; Overview gains `sessions.activeNow`. Own current device: 400.
- `services/logRetention.service.ts`: the daily run also deletes Session rows ended or expired over 30 days ago.
- `services/systemInfo.service.ts`: Database & Storage lists "Sign-in sessions" (30-day clean-up).

**Frontend**
- `pages/developer/ActiveUsers.tsx` (new, lazy-loaded), tab "Active Users" after Employee Activity (`DeveloperLayout.tsx`,
  `App.tsx`): status / person filters, 25 per page, refresh every 60 s only while open and visible, Refresh button,
  confirmations, "This device (you)" without buttons; own other devices: "Sign out my other devices".
- `DeveloperOverview.tsx`: "Active now" card + link. `lib/developer.ts`: types, labels ("Signed-out device",
  "Signed-out device IP address" so they are not confused with the Admin's own device in the details).
- `ChangePassword.tsx`: success message says the other devices are signed out.

### Tests (all local, Docker copies of the 2026-12-31 11:07 production backup restore; WhatsApp dry-run)

| Suite | Result |
|---|---|
| 36F API (new) | **146 / 146** |
| 36F browser (new, Playwright, several browsers at once) | **43 / 43** |
| 36A | 36 / 36 + 20 / 20 |
| 36B | 26 / 26 + 18 / 18 |
| 36B ext | 92 / 92 + 39 / 39 |
| 36C | 103 / 103 + 32 / 32 |
| 36D | 62 / 62 + 30 / 30 |
| 36E | 72 / 72 + 64 / 64 |
| Language toggle | 36 / 36 + 30 / 30 |
| Phase 32 WhatsApp: D1 56/56, D2 19/19, D3 35/35, OC API 28/28 + UI 19/19, regress OFF 14/14 + 17/17, ON 22/22 + 17/17 | all pass |
| Phase 32 C1 | 21 / 23 (same 2 old checks as before 36F: they send no consent choice, refused since Phase 32 D1) |

36F API test covers: migration; sign-in row (7 days, IP, device); last seen at most once a minute; sign-out (+ record,
old cookie refused, broken / missing cookie); Admin one device / all devices / own account keeps current device;
403 for Manager and Employee and 401 signed out on all 4 addresses; expired / foreign / missing rows; old tokens (6
parallel requests → one row, same expiry, new cookie, revoked stays revoked, refused if issued before
`devicesSignedOutAt`, sign-out without a row); own password change; forgot-password reset; suspend by Manager,
deactivate, reject, delete, permanent delete; statuses, filters, paging, Overview count, Database tab, Security groups,
Employee Activity; clean-up (only rows ended / expired over 30 days); no token / cookie / session id in any log row;
only the shared place writes `passwordHash`; speed (40 × `/auth/me` average 3.6 ms locally; lookup by primary key);
WhatsApp and every business table unchanged.

Old test copies updated for 36F (test-side only): 36E expects 37 migrations and 8 tabs, and signs in again after its
2029 faked-clock clean-up (which correctly removes today's sessions, long expired by 2029); 36D's test data keeps its
2 Trash orders inside their 30 days (they expired 26 Dec and the existing Trash purge removed them; not 36F).
Build: backend tsc + eslint, frontend tsc + eslint (changed files) + vite build all clean.

### Remaining notes (no action needed for deploy)

- Login rate limit (5 per 15 minutes per IP, unchanged) applies as before; the browser test signs extra browsers in
  through the API to stay under it.
- The Active Users list shows browsers from their first request after release; unused browsers appear when used.
- A pre-36F browser that is never used again simply expires within 7 days of its old sign-in.

### Before deploying (separate approval)

Fresh production backup + restore check, migration rehearsal on it (expect 37 migrations, Session empty, User rows
unchanged apart from the empty column), then commit only the 36F files. Release effect: nobody is signed out.
Rollback: revert the commit; old code ignores `sid`, so everyone stays signed in; table and column can stay.

### Deployment (2026-12-31)

The owner approved: "Start Phase 36F deployment with fresh backup first" (expired sign-ins counted in the "signed out"
number, the "Signed-out device" labels and the test data updates approved; C1, 500-vs-400 and the purged-customer
clean-up left open).
1. **Backup** 14:10 IST: `D:\pashuseva\backups\pashuseva-full-2026-12-31_1410IST-prePhase36F.dump`
   (516,486 bytes, SHA256 `8de799731253e315ab67707d2f2effbed914b45db17c7e696e5b98754e6c366e`, `.RESTORE.txt` alongside).
   Production then: 36 migrations / 0 failed; Order 666, Customer 594, OutboundMessage 300, AuditLog 453, User 48;
   switches ON/ON; 20 templates APPROVED.
2. **Restore check:** restored locally, 0 errors; all 29 tables identical to production (row count + content md5).
3. **Migration rehearsal** on a copy: 37 migrations, `migrate diff` = no drift, `Session` empty, User rows identical apart
   from the new empty `devicesSignedOutAt` column, every other table unchanged.
4. **Commit** `ff29330` (36F files + docs only; `PHASE30_TODO.md` not included), pushed with doc commit `881e4f0`.
   Vercel live ~14:12 IST, Render ~14:13 IST (migration applied).
5. **Read-only production check** after deploy: 37 migrations / 0 failed; `Session` table with 12 columns; 1 old sign-in
   upgraded to a session (legacy), 0 ended; `devicesSignedOutAt` set for nobody (nobody signed out at release);
   User fingerprint equals the rehearsal; switches ON/ON; 20 templates APPROVED (only `checkedAt` refreshed at Render
   start); Order 666, Customer 594, OutboundMessage 300, Payment 187, Product 46.
6. **Production Verified** 2026-12-31: the owner confirmed (1) System Information shows `ff29330`; (2) Active Users shows
   "This device (you)"; (3) signing the phone out from Active Users sent it to sign-in on its next tap; (4) Security &
   Login shows "Signed out by Admin". Read-only evidence: the iPhone session signed in 15:05:21 IST was ended with reason
   `ADMIN` by the Admin at 15:06:37 IST, with a matching "Signed out by Admin" SECURITY row (15:06:37). Two earlier
   ordinary sign-outs (14:58, 14:59 IST) recorded as "Signed out".

---

## 20. Employee Activity: WhatsApp areas (deployed + production verified 2026-12-31, commit `a36c057`)

**Status: Deployed 2026-12-31 ~15:09 IST, commit `a36c057`; Production Verified ~15:31 IST.** Owner's request:
"Developer → employee activity, add a area whatsapp and add all the whatsapp notification to that, the whatsapp order
confirmation and whatsapp dispatch notification in that".

### Owner's decisions (2026-12-31)

- Three WhatsApp areas instead of one, listed after Trash:
  - **WhatsApp notifications** (`WHATSAPP_NOTIFICATIONS`): every order confirmation / dispatch notification step from
    the order history (`OrderActivity` actions starting "WhatsApp "): queued, not sent, sent, delivered, read by the
    customer, failed, status unknown, resent, marked as sent / failed by staff.
  - **WhatsApp consent** (`WHATSAPP_CONSENT`): "WhatsApp consent recorded", "WhatsApp consent changed", "WhatsApp message
    language changed" (`CustomerActivity`).
  - **WhatsApp admin** (`WHATSAPP`, key unchanged): switches on / off and resends (`AuditLog`, no module).
- The 428 one-time Phase 32 WhatsApp number backfill rows ("WhatsApp number set (one-time backfill, Phase 32)") **stay
  under Customers** (a customer-details change; no message sent).
- Automatic steps (sent / delivered / read, no person) are **credited to whoever triggered the message**: shown as
  "Automatic (WhatsApp)" with "for <employee>"; the Person filter includes them.
- "WhatsApp message resent" is **shown** as "WhatsApp message manually resent" (display only; the stored AuditLog text
  and the WhatsApp code are unchanged).

### What changed (5 files, read-only feature, no migration)

- `backend/src/services/activity.service.ts`: area chosen per row in the UNION; `credit` column = `triggeredById` of the
  latest `OutboundMessage` of the same order and type created at or before the step (index `OutboundMessage(orderId,
  type)`); Person filter also matches `actor is null and credit = person`; rows carry `creditedToId` / `creditedToName`;
  display wording map for the resend.
- `backend/src/schemas/developer.schema.ts`: the two new area values.
- `backend/src/services/activityExport.ts`: CSV area labels; Person column "Automatic (WhatsApp) for <name>".
- `frontend/src/lib/developer.ts`, `frontend/src/components/developer/ActivityDetailsDialog.tsx`: area labels and order,
  "Automatic (WhatsApp)" + "for <name>" in the table and the details pop-up.

### Tests (local, copy of the 2026-12-31 14:10 backup, WhatsApp dry-run)

- New API test 36/36 (areas and counts, manually-resent wording, crediting checked row by row against
  `OutboundMessage`, CSV, access 403/401, nothing written). New browser test 17/17 (area list and order, automatic rows,
  details pop-up, Person filter, consent, admin, Orders / Customers without WhatsApp rows, no page errors).
- 36D regression 64/64 API (test-side update: expected per-area counts split for the new areas) and 30/30 browser.
- Backend tsc + build, frontend build clean.

### Deployment (2026-12-31)

The owner approved commit + deploy on condition that the Phase 36F production check was completed first (done 15:06 IST,
section 19).
1. **Backup** 15:01 IST: `D:\pashuseva\backups\pashuseva-full-2026-12-31_1501IST-preWhatsAppAreas.dump`
   (524,579 bytes, SHA256 `d44c2a807b69b7db175a04d70e6b9580426779809ae6b3a4b973374c89e226d2`, `.RESTORE.txt` alongside).
   Production then: 37 migrations / 0 failed; switches ON/ON, not paused; 20 templates APPROVED; Order 666, Customer 594,
   OutboundMessage 309, AuditLog 456, User 48, Session 4.
2. **Restore check:** restored locally, 0 errors, 37 migrations; 29 of 30 tables identical (row count + content md5);
   `Session` differed only by live `lastSeenAt` updates between dump and fingerprint.
3. **Commits:** docs `f699409` (36F verified) and `a36c057` (the 5 files only; `PHASE30_TODO.md` not included), pushed
   15:08 IST. Vercel serving the new `developer-*.js` chunk; Render restarted 15:09:58 IST (template refresh time).
4. **Read-only production check** after deploy: 37 migrations / 0 failed; switches ON/ON (last changed 2026-12-18), not
   paused; 20 templates APPROVED; no outbound message created by the deploy; table changes only from normal use and
   delivery updates of messages already sent. Rows per area then: Orders 3,195; WhatsApp notifications 689 (380
   automatic); WhatsApp consent 140; WhatsApp admin 6 (3 resends); Customers 1,234 including the 428 backfill rows.
5. **Production Verified** 2026-12-31: the owner confirmed all seven checks (area list, notifications with "Automatic
   (WhatsApp) for <name>", details pop-up, Person filter, consent and admin incl. "manually resent", Orders / Customers
   without WhatsApp rows, CSV export). Read-only evidence of the export: Download History #459, 15:30:53 IST, "Downloaded
   activity log (CSV)", 1,586 rows (filters: All areas, 2–31 Dec). The area-filtered export was tested locally.
