# TODO

## Current open items (2026-12-15) — read this section first

Everything below "History" is the older log. Items there that are not repeated
here are done, obsolete (Supabase era, replaced by Neon in PR #41), or folded in.

Production check 2026-12-15: /api/health?deep=1 database ok; /api/loads 200.
AI Gateway reports `credits_required`, so the "AI draft" buttons stay hidden
(the frontend already handles that).

### Frank (content / business sign-off)
- [ ] Final Market and Service form fields (current fields are placeholders).
- [ ] Equipment classes, equipment types, transporter sign-up requirements
      (`lib/transport.js` + `Marketplace.classes`/`equipmentTypes` in `public/app/marketplace.js`).
- [ ] Load-post layout for the shipper and transporter sections.
- [ ] Final homepage icons (generic SVGs for now).
- [ ] Beta scope sign-off.
- [ ] Review FAQ, Terms, About and pricing copy (2% platform fee, 98% to driver).
- [ ] Legal entity for the privacy policy, and a lawyer's look at it and at the
      "legally binding" contract wording.
- [ ] Stripe: sandbox account and the checkout scenario he wants.
- [ ] Domain access so sovr1n.com can be verified in Resend (DNS at Namecheap).
- [ ] Class A–D mapping for existing loads (small/medium/large/heavy).

### Jason (owner decisions, keys, accounts)
- [ ] LICENSE copyright holder (currently Jason Manuel).
- [ ] Scrub old personal details from git history? (force-push; needs a yes).
- [ ] Which Neon account owns production branch `br-odd-voice-be3ylqm1`; record the login.
- [ ] Empty Neon project `floral-glade-26253389` and old Supabase `pebqmuumwygrpjofdwfy`: keep or retire.
- [ ] Add sovr1n.com in Resend once Frank grants DNS, then paste SPF/DKIM at Namecheap.
- [ ] Neon AI Gateway credits, only if the "AI draft" feature is wanted.
- [ ] One real sign-up on production (avoid fake accounts on Frank's site).
- [ ] Dependabot PRs #46 (minimatch patch) and #47 (includes @vercel/functions 4.0 major).

### Later scope (not beta)
- [ ] "Add to load board" on market listings after 50 members + legal review.
- [ ] Open Hotshot and Commercial classes (flip `open` in `lib/transport.js` and `public/app/marketplace.js`).
- [ ] Messaging notifications / real-time updates.
- [ ] Payments checkout, Rentals, Community Calendar.
- [ ] Root `index.html` / `beta.html` are legacy copies Astro does not build from;
      `beta.html` must stay identical to `public/beta.html` per DECISIONS 003.

---

## History

## Profile and transportation wireframes

- [ ] Confirm the Class A–D mapping for existing loads before deploying. The preview maps the four classes to small, medium, large, and heavy in that order.
- [ ] Define and persist load scheduling, notes and mileage, market stock, rentals, calendar applications, reservations, and messaging.

## Nov 11 meeting follow-up

- [x] Improve the homepage hierarchy, beta invitation, and footer navigation.
- [ ] Confirm the owner’s Stripe account is ready before implementing checkout.
- [ ] Use production runtime logs to diagnose HTTP 500s from the listings, providers, and loads APIs.

## Added 2026-11-12 (beta audit)

- [ ] **Owner decision: founder/brand lines** — homepage JSON-LD and FAQ name Jason Manuel / Chaotically Organized AI as founder and alternateName; /beta footer says "© 2026 Chaotically Organized AI". Should match the Aug 28 agreement (Frank as sovr1n founder, no COAI brand).
- [ ] **Privacy policy** — site collects name, email, phone, license and insurance details with no privacy policy (CalOPPA). Needs the owning entity and a lawyer's look.
- [ ] **Attorney check** — contract text "This contract is legally binding" and Terms "Contracts protect all parties legally".
- [ ] **Check /api/health on production** — confirm hasSupabaseAnonKey and hasServiceRoleKey are true; without the service key every API route returns 500.
- [ ] **Merge or fold PR #22** — removes ?key= admin auth, stricter CI.
- [ ] **Build /api/beta/send-survey** or remove the survey button from the admin page.
- [ ] **New scope, not beta** — payments checkout, Rentals, Community Calendar, profile page per Frank's Oct 25 wireframes.


## Critical — Blocking Beta Launch

- [x] **Apply schema to Supabase** — All three SQL files run manually in Supabase SQL Editor (2026-10-10)
- [x] **Partial Vercel env vars** — SUPABASE_URL, RESEND_API_KEY, EMAIL_FROM set via Vercel MCP (2026-10-10)

- [ ] **Get Supabase keys + finish Vercel env vars** — Go to https://app.supabase.com/project/pebqmuumwygrpjofdwfy/settings/api; copy anon key and service_role key; paste to Claude to set SUPABASE_ANON_KEY + SUPABASE_SERVICE_ROLE_KEY in Vercel and update app/config.js

- [ ] **Fix app/config.js anon key** — Replace placeholder in BOTH `app/config.js` AND `public/app/config.js` once anon key is available

- [ ] **Verify sovr1n.com in Resend** — Resend dashboard → Domains → Add Domain → sovr1n.com; add DNS TXT records. Blocked on DNS access from domain registrant.

- [x] **Wire /beta form to API** — Done. `beta.html`, `public/beta.html`, and `src/pages/beta.astro` now POST to `/api/beta/signup`. API updated: broader `validRoles`, `problem` optional, email URL uses `req.headers.host`.

## High Priority

- [ ] **Set up RLS policies** — After applying schema, add Row Level Security policies to Supabase tables. At minimum: users can only read/write their own rows in users, listings, loads, orders; providers are publicly readable.

- [ ] **Email provider integration** — `api/email/send.js` exists but has no real email provider. Integrate Resend (preferred — MCP tool available) or SendGrid. The beta signup confirmation email is already templated, just needs a live sender.

- [ ] **Merge or close PR #3** (Vercel Web Analytics) — Open draft PR from Vercel bot. Adds `/_vercel/insights/script.js` to index.html for Web Analytics. Speed Insights already present. Decide: merge or close.

## Medium Priority

- [x] (removed 2026-12-15) **Remove or archive Flutter/Dart files** — `lib/main.dart`, `lib/app_test.dart`, `lib/core/`, `lib/data/`, `lib/domain/`, `lib/ui/`, `pubspec.yaml` are leftover from an abandoned mobile prototype. They clutter the repo and are not used.

- [x] **Fix email/send.js absolute URL** — `api/beta/signup.js` now uses `req.headers.host` to construct the base URL dynamically (works in both production and preview).

- [ ] **Supabase MCP verification** — The Supabase MCP (mcp__Supabase__*) could not access project pebqmuumwygrpjofdwfy in the last session. Verify the MCP connection has the correct project selected before attempting schema changes through it.

## Low Priority / Nice to Have

- [ ] **Stripe wiring** — Schema has stripe_customer_id and stripe_connect_account_id columns, and lib/stripe.js exists, but no API route uses Stripe for actual payments yet. Wire up when ready for monetization.

- [ ] **Driver verification** — `api/driver/verify.js` exists (CDL/license upload endpoint). Needs storage bucket setup in Supabase and integration with the frontend profile page.

- [ ] **Contract generation** — `api/contracts/generate.js` exists. Needs testing and frontend integration.

- [ ] **Admin beta tester dashboard** — `public/beta/admin.html` and `api/beta/testers.js` exist. Needs auth gating and testing.

- [x] (root app/ removed 2026-12-15) **Consolidate app/ duplication** — `app/` at root and `public/app/` are now duplicates. When editing JS scripts, update both. Long-term: delete root `app/` and use only `public/app/` as canonical. Update `.astro` page script src paths if needed.
- [x] **Merge feature branch** — PR #10 merged 2026-10-06. Astro migration, beta-signup page, marketplace schema, .ai/ memory, launch countdown all on main.

## Done

- [x] **SOVR1N metallic logo** — `public/logo-dark.png` and `public/logo-light.png` added. All pages use `/logo-dark.png` in nav header and hero. PR #17 merged 2026-10-08.
- [x] **Horizontal role box wording confirmed** — Market (Shoppers/Shop owners), Services (Customers/Providers), Transportation (Drivers/Loads) already correct; no changes needed.
- [x] Astro v7.3.5 migration — `src/pages/` pages, `@astrojs/vercel` static adapter, `npm run build` verified (3 pages, 0 errors)
- [x] Beta-signup page Phase 1 — new hero copy, 5-field form, QR code, wired to `/api/beta/signup`
- [x] Chrome Design System adopted (Decision 001)
- [x] Third-party identity references purged from main codebase (Decision 002)
- [x] /beta page created and live at www.sovr1n.com/beta (PRs #8, #9)
- [x] public/index.html (old design) deleted (routing fix)
- [x] public/beta.html added (routing fix, Decision 003)
- [x] Vercel Speed Insights added to all pages
- [x] Security headers (CSP, X-Frame-Options, etc.) in vercel.json
- [x] API rate limiting and input sanitization in lib/security.js
- [x] CI workflow (.github/workflows/ci.yml)
- [x] Dependabot configured (.github/dependabot.yml)
- [x] .ai/ persistent memory initialized (this session)


## Security remediation — 2026-10-17

Branch: codex/security-audit-2026-10-17.
Changed lib/admin-auth.js to require x-admin-secret or Bearer headers; query.key
no longer authenticates. The existing admin dashboard already uses headers.
Added a URL-credential regression test; all 45 tests pass. CI now uses Node 24,
npm ci, production dependency auditing, build and tests without suppressing failures.
Removed nonexistent lint/typecheck commands; repaired the CodeQL language matrix
and updated CodeQL actions. Refreshed the lockfile and pinned the routing utility's
path-to-regexp dependency to 6.3.0 via a scoped override; no forced adapter downgrade.
Preserved the existing SECURITY.md policy. No database migrations, production credentials, or deployment
settings changed. Check the PR and GitHub checks before merging. Provider credential
rotation and existing deployment/schema TODOs remain separate work.

- Layout-only release: verify active deployment's homepage, marketplace, profile, beta, signup and admin shells after publishing. Live provider and payment testing remain separate.

## Added 2026-12-10 (site sweep)
- [x] Fix user-facing 10% pricing inconsistencies to 2% on completed transactions (src/pages/index.astro, pi/contracts/generate.js).
- [x] Restyle exposed /beta/admin.html and /beta/city-requests.html to match main dark Chrome header/footer/wordmark.
- [ ] Confirm DESIGN.md, package.json description, and LICENSE metadata naming (non-page) should be updated.

## Added 2026-12-13 (audit)

- [ ] Owner: decide LICENSE copyright holder (currently Jason Manuel).
- [ ] Owner: decide whether to scrub prohibited personal details from git history (needs force-push).
- [ ] Owner: check `GET https://www.sovr1n.com/api/health?deep=1` and run `node scripts/verify-wiring.js --real` against Neon.
- [ ] Close Dependabot PRs #39 and #44 once this branch merges (vercel CLI removed; overrides cover zod/tar). Re-open the @astrojs/vercel 12 major separately if wanted.
- [ ] Frank to review the Terms/FAQ wording changes (driver earnings now "98% ... 2% platform fee").

## Added 2026-12-13 (Dec 12 meeting build)

- [x] **Before deploying PR #45:** schema applied to production Neon 2026-12-14 (see HANDOFF). PR #45 fast-forwarded to main the same day.
- [ ] Frank: final Market and Service form fields (current fields are placeholders).
- [ ] Frank: equipment classes, equipment types and transporter sign-up requirements (`lib/transport.js` and `Marketplace.classes`/`equipmentTypes` are placeholders; keep them in step).
- [ ] Frank: load-post layout for the shipper and transporter sections.
- [ ] Frank: choose final homepage icons (generic SVGs for now).
- [ ] Enable "Add to load board" on market listings once SOVR1N has 50 members and the legal review is done.
- [ ] Open Hotshot and Commercial classes later (flip `open` in `lib/transport.js` and `public/app/marketplace.js`).
- [ ] Messaging: no notifications or real-time updates yet; the chat refreshes when opened.

## Added 2026-12-14 (production DB fix + main merge)

- [ ] Owner: identify which Neon account/org owns the production database (branch `br-odd-voice-be3ylqm1`). It is not in any of the 13 projects visible to the Neon CLI login chaoticallyorganizedai@gmail.com (org-aged-river, org-tiny-unit), nor the blunts954 org. Record the login so access isn't tied to one laptop file.
- [x] (done 2026-12-14; old file kept as `.env.local.bak-empty-floral-glade`) Owner: fix `Desktop\projects\sovr1n-main\.env.local` — `neon link` pointed it at the EMPTY project `floral-glade-26253389`. Copy `.env.local` from `C:\Users\blunts\sovr1n` or work from that folder. Do not run `db:push` from sovr1n-main until fixed.
- [ ] Decide what to do with the empty Neon project `floral-glade-26253389` ("sovr1n") — it is unused.
- [ ] Supabase project `pebqmuumwygrpjofdwfy` is no longer used by the app; keep as backup until confirmed nothing is missing, then retire.
- [ ] Run one real sign-up on production (not tested on 2026-12-14 to avoid creating a fake account on Frank's site).
- [ ] Close/clean Dependabot PRs #39/#44 now that main has the overrides.
- [ ] Email: sovr1n.com is NOT a domain in the Resend account (only callharbison/aspen2homes/harbisonstandard). DNS is at Namecheap (registrar-servers.com nameservers). Add sovr1n.com in Resend, then paste its SPF/DKIM records at Namecheap.
