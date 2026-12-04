# Phase 33 — Customer edits reach undispatched orders

Status: tested locally and approved by the owner (2026-12-04). Released in the commit that adds this file.

## Rule
- [x] Customer name, phone or address edited → every **Not Dispatched** order of that customer follows, including orders in Trash.
- [x] Everything else (dispatched, in transit, delivered, returns, lost, damaged, cancelled) keeps what it showed.
- Decided by **delivery status**. Order status can't decide it: dispatching sets Confirmed automatically, but staff can also set Confirmed before dispatch.

## How
- `backend/src/utils/orderContact.ts` holds the whole rule; `customerService.update` runs it in one transaction with the customer save.
- The customer and their orders are locked first, so a dispatch or new order at the same moment is fully before or fully after the edit.
- Migration `20261204120000_order_contact_snapshot`: two nullable columns on `Order` (`contactName`, `contactPhones`), no backfill. Orders used to read name/phone live, so a closed order now keeps the old values just before the first edit that would change them.
- History is one entry per changed field (old → new, staff, time) on both the customer and the order.
- Permanent customer deletion also clears the kept names/phones and these history values.
- Orders download: PIN code, district filter and district list use the order's own address.

## Known limits
- Name/phone changes made before this release can't be recovered: older orders show the value current at release.
- WhatsApp messages are sent to the customer's **current** WhatsApp number (consent belongs to it; the old number may now be someone else's). Their text uses the order's own name and address, including when resent.
- An order an Admin moves back to Not Dispatched keeps its details until the customer is next edited.

## Existing mismatches
- [x] Production backups of 2026-12-04 16:31 and 17:20 IST: 109 undispatched orders, **0** with a different address. Nothing to correct.

## Verification
Scripts and results: `D:\pashuseva\backups\phase33-verification`.

## Release (after GO)
- [x] Fresh backup 2026-12-04 17:20 IST, restore tested (with and without the new columns)
- [x] Commit only the Phase 33 files. `messaging/snapshot.ts` also holds unreleased WhatsApp template work: commit only the two `contactName` edits from it
- [ ] Push; check the Render log: the Datasource line has no `-pooler`, migration applied
- [ ] Production check
