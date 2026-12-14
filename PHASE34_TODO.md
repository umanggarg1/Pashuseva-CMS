# Phase 34 — Public privacy policy page

Status: built and tested locally (2026-12-14). Not committed or deployed yet: waiting for the owner's GO.

## Why
- Meta needs a public Privacy Policy URL before the WhatsApp app can be published (Phase 32 go-live, Step 4).
- The website had a `/privacy-policy` link in the footer, but it only showed "Content for this page is coming soon."

## What
- [x] `frontend/public/privacy-policy.html`: the policy as a plain HTML file. Vercel serves it as-is, so it reads without JavaScript and without logging in (Meta's checker may not run JavaScript).
  - Owner details: PashuSeva, operated by Akash Enterprises; Kanina, Haryana; phones 9729422066, 8168376654; gargakash21@gmail.com. English only (owner, 2026-12-14).
  - Last updated: 14 December 2026.
  - Matches what the CRM does: WhatsApp only with consent; STOP stops messages; shared only with WhatsApp/Meta, India Post and hosting providers; never sold.
- [x] `frontend/src/pages/PrivacyPolicy.tsx`: the old `/privacy-policy` route (footer link, bookmarks) now opens `/privacy-policy.html`.
- [x] `frontend/src/App.tsx`: route switched from the "coming soon" page to the new one.
- Unchanged: About, Contact and Terms pages still show "coming soon".
- No backend, database or WhatsApp change.

## Verification (local)
- [x] Type check and lint pass.
- [x] Production build; Playwright against a server that follows `vercel.json` (exact file first, else `index.html`): 16/16.
  - Without JavaScript: 200, HTML, full text, title, no login form.
  - `/privacy-policy` → `/privacy-policy.html` for a visitor who is not logged in.
  - Back link goes to the site root.
  - 360px phone: no sideways scroll; dark mode readable.

## Release (after GO)
- [ ] Commit only the Phase 34 files (not `ResendMessageDialog.tsx`, `PHASE32_TODO.md` or `PHASE30_TODO.md`)
- [ ] Push; Vercel deploys the frontend (backend not affected, no restart)
- [ ] Open `<CRM address>/privacy-policy.html` in an incognito window: the policy shows without login
- [ ] Meta → Pashuseva → App settings → Basic → Privacy Policy URL = that link → Save → publish the app
