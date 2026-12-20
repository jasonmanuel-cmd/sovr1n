# PROJECT STATE

> **Reading guide (audit 2026-12-20):** `main` = 9a867bb. Sections are newest-first down to "Status 2026-12-13"; everything under "Last Updated: 2026-10-10" is Supabase-era and HISTORICAL. The app runs on Neon + first-party JWT auth, not Supabase.

## Audit snapshot 2026-12-20

- **Merged to main in the last 48h:** PR #50 (Dec 18, Dec 17 call fixes + Community Calendar), PR #51 (Dependabot, 6 updates), PR #52 (Dec 20, Services directory-only). Earlier: #49 (fee calculator, 2.6%) merged Dec 15, #45 (Dec 12 meeting build) Dec 14. Dependabot #39/#44/#46/#47 are closed unmerged. Open: draft #48 (weekly secret scan fix, dead legacy code removal, since Dec 15).
- **Production probe (GET only, Dec 20):** `/api/health?deep=1` database OK; `/api/listings` 200 with live data; `/api/events` 200 `[]`. AI Gateway: `model_not_in_catalog` for `gpt-5-mini` (the "AI draft" buttons stay hidden).
- **NOT confirmed:** whether `npm run db:push` was run on production after PR #50 (adds `users.contact`, `events`). `/api/events` returns `[]` even when the table is missing, so the 200 proves nothing. Test by saving a profile contact link or posting an event.
- **NOT confirmed:** `npm ci` on main (HANDOFF Dec 20 says the lockfile is out of sync after #51; not re-checked).
- **Repo hygiene seen:** orphaned Flutter/Dart files still in `lib/` and `pubspec.yaml`; root `app/` has drifted from `public/app/` (the root copy lacks fees.js, nav.js, calendar.js, people.js and is not served); stray `34.jpg`, `35.jpg`, `test.txt` in the root.

## Status 2026-12-20

Services is a directory only (Frank's Dec 20 email). Merged to main as PR #52 (Dec 20): the Service Providers page banner now reads "Browse local providers, compare example prices, and contact them directly. Services aren't booked or paid for through SOVR1N." (Frank's wording). The Offer a service form no longer shows the fee calculator or the 2.6% fee line, and the FAQ says only the Market form shows the fee breakdown. Market, Drivers, Terms and the About fee list still say 2.6%.


## Status 2026-12-18

Beta fixes from the Dec 17 call with Frank, merged to main as PR #50 on Dec 18 (branch `claude/project-thread-hzczkh`). Frank reviews by Sunday Dec 20 and gives go or no-go for a small, no-charge Bakersfield beta (answer not recorded here yet).

Community Calendar (Dec 18): members post events (title, date, start and optional end time, public place, optional ZIP, details, link) at `/api/events`; lib/events.js validates and lists upcoming events (until they end, or 6 hours after start with no end time). Home's Community Calendar tile now opens it. Reads tolerate a missing `events` table so profiles keep loading before `npm run db:push`.

- **Back navigation:** `public/app/nav.js`. Every screen is a history entry with a `#/module[/id]` address; listing detail, sign-in box, messages panel and menu are entries too. Browser Back steps one screen, refresh and links reopen the screen, in-site back arrows call `App.back()` (on a direct link they go to the parent list in place). Home links call `App.goHome()`. `App.closeAllModules()` / `closeDetailView()` are now visual-only helpers.
- **Reverse calculator:** `Fees.priceForNet(net)` in `public/app/fees.js` (lowest list price whose take-home, with the same rounding, is at least the target). The calculator box has two modes and a "Use $X as my price" button.
- **ZIP + radius:** Market and Services posts ask for a ZIP and 20 or 30 miles, saved in `listings.details` (`zip`, `radiusMiles`; `lib/values.js`). Shown as "ZIP 93308 · within 20 miles". Display only: there is no distance filter yet.
- **Profile contact:** `users.contact` JSONB (new column, `neon/schema.sql`) with website, up to 3 social links, business email/phone, preferred channel and `public`. Validated in `lib/contact.js`; `/api/users/:id` returns it only when `public` is true.
- **Privacy:** public listing, load and provider-list responses no longer include the member's full legal name (`users.full_name`); pages show `poster.name`.
- **Logo:** Frank's Dec 17 transparent logo is `public/sovr1n-logo.png` (1200x194) on every page.


## Status 2026-12-15

Fee calculator and 2.6% fee on branch `claude/project-thread-sr8jjy` (merged to main as PR #49 on Dec 15). The Market and Services posting forms show a live breakdown under the price: SOVR1N fee 2.6%, Stripe card processing 2.9% + 30 cents, and what the seller receives ($20 -> $0.52, $0.88, $18.60). Rates live in `public/app/fees.js`, loaded by the page as `window.Fees` and required by `api/contracts/generate.js`, so the delivery contract also uses 2.6% (driver keeps 97.4%). All site copy, Terms and a new FAQ entry say 2.6%. `npm test` 202/202 with embedded Postgres; `npm run build` passes. Checkout still does not exist, so no card is charged yet.

## Status 2026-12-07

Owner-confirmed UI/copy fixes applied on `cipher/sovr1n-frank-launch` (no commit/push). Login/register UX updated in `src/pages/index.astro`: SOVR1N caps in auth copy, login Sign Up is now a same-size button as Sign In, register keeps existing fields but only first/last name + email + password required, business/phone optional, added name-privacy note under name fields, and added show/hide password toggles. `public/app/auth.js` + `app/auth.js` and `api/auth/register.js` were aligned to the same required-field rule. Pricing updated to **2% on completed transactions across the board; no monthly fees** (index/legacy index/app contract copy). Added a Rentals "coming soon" placeholder module (rental page edit file was not available). Replaced `image-sitemap.xml` to remove prohibited legacy brand/domain content. Build passes (`npm run build`, 3 pages). `npm run test` had 2 local env import failures (`@neondatabase/serverless` missing) and 21 passing tests.


## Status 2026-11-30

Design + functionality pass on branch `arena/378bdd51-sovr1n`. Refined the Chrome Design System (hero overline + gradient headline, glass beta banner, icon-tile role cards, city chips, taller map, scroll-reveal trending, richer footer, refined buttons/sheets/toasts) across `src/pages/index.astro`, `beta.astro`, `beta-signup.astro`, and `public/marketplace.css`. Fixed client bugs: `App.setCity` crash on missing `closeCityModal` (broke city switching), `window.currentCity` never synced (search always used Bakersfield), drivers/load-board search queried listings instead of loads, provider search queried listings instead of providers, fake chat thread + canned auto-reply replaced with an honest "messaging coming soon" state, dead Contact buttons wired to that state, register now auto-signs-in to the profile, error banners gained Try again, listings search API now matches title/description as well as tags, and load posts persist timeframe/prior damage/vehicle inside the description (parsed back into the board table).

BLOCKER: Supabase project `pebqmuumwygrpjofdwfy` is paused and `restore_project` is denied — the org has unpaid invoices ("Settle outstanding payments before trying to restore project"). Until billing is settled and the project restored, every DB-backed API on production returns 500 (health is fine). A dev-only mock API (`scripts/dev-api.js`, `npm run dev:api`, proxied by `astro.config.mjs` in dev only) lets the site be developed/previewed meanwhile.

## Profile and transportation wireframes

The homepage uses the SOVR1N wordmark supplied in the wireframe PDFs. Transportation now opens a four-class selector and filtered board, and the account control opens a private profile dashboard with owned listings.

## Homepage polish

The Astro homepage puts the beta and marketplace actions ahead of the map, uses the existing Chrome palette, and styles the page without the Tailwind CDN. Stripe onboarding and checkout are still pending. The production browse API failures identified in the audit remain open.

## Status 2026-11-24

A static-audit pass flagged `Access-Control-Allow-Origin: *` on `/api/orders`, `/api/orders/[id]`, and `/api/reviews` — authenticated endpoints that return order/review data. Added `lib/cors.js` (allowlists `https://sovr1n.com` / `https://www.sovr1n.com`, plus localhost in non-production) and wired all three routes to it. No other API routes had the wildcard.

## Status 2026-11-12

- Live at www.sovr1n.com, Astro static build on Vercel; public beta, Bakersfield first.
- Client: Frank Hernandez, under the Aug 28 development agreement. Paid through the beta phase; next milestones are launch and post-launch.
- Beta fixes in draft PR from claude/project-thread-se0edh (stale countdown banner, admin activate/remove 404s, sitemap/robots, driver-pay text, lockfile sync).
- No checkout exists yet; pricing is displayed only. Rentals, Community Calendar and profile pages from Frank's Oct 25 wireframes are not built.
- Notes below this section date from Oct 10 and are partly stale (the Astro migration happened despite Decision 004).


---
**HISTORICAL (Oct 2026, Supabase era). Kept for context; do not act on it.** Supabase keys, the anon-key placeholder, Supabase RLS and the Supabase "Current Objective" below are all superseded by the Neon migration (see "Status 2026-11-30 (2)" and "2026-12-14" further down). Open items from this era that still matter are tracked in `.ai/TODO.md`.

Last Updated: 2026-10-10
Current Branch: claude/marketplace-schema-layout-0emf5a
Last Known Good Commit (main): 077f305 — feat: add SOVR1N metallic logo (PR #17 squash merge)

## Project

Name: sovr1n
Purpose: Local marketplace for Kern County / Bakersfield, CA — connects buyers, sellers, service providers, CDL/hot-shot drivers, and freight shippers in one app
Production URL: https://www.sovr1n.com
Beta landing page: https://www.sovr1n.com/beta
Repository: https://github.com/jasonmanuel-cmd/sovr1n

## Key People

- Frank Hernandez — Founder / public face, Chaotically Organized AI
- Jason Manuel — Developer / architect

## Technology

Frontend: Astro v7.3.5 static build — Chrome Design System (--surface-0: #0a0a0f, --warm: #4a9eff, Space Grotesk + Inter fonts)
Backend: Vercel serverless functions (Node.js, CommonJS, /api/ directory)
Database: Supabase (Postgres + Auth + RLS) — project ID: pebqmuumwygrpjofdwfy
Hosting: Vercel — cleanUrls: true, adapter: @astrojs/vercel (static), output: dist/ + .vercel/output/
Authentication: Supabase Auth (JWT via supabase-js)
Payments: Stripe (keys and schema columns present, not yet fully wired)
Insights: Vercel Speed Insights (/_vercel/speed-insights/script.js)

## Current Architecture

Astro v7.3.5 static build. Pages live in `src/pages/` as `.astro` files. `npm run build` runs `astro build`, which outputs to `dist/` and `.vercel/output/static/`. The `@astrojs/vercel` adapter handles Vercel deployment. Existing `api/` serverless functions are deployed by Vercel independently. `public/` directory assets (including `app/*.js` browser scripts) are copied to the build output at the same paths.

API routes live in `/api/**/*.js` as Vercel serverless functions. All API handlers use `lib/security.js` for rate limiting and CSP headers, `lib/auth.js` for authentication middleware, and `lib/errors.js` for consistent error responses.

The Supabase client is split: `lib/supabase.js` (anon key, for authenticated user requests) and `lib/supabase-admin.js` (service role key, server-side only). Frontend config is in `app/config.js` — loaded as a plain script tag.

## Working Features

- `/` — Main app: city selector, marketplace overview, Chrome Design System dark theme
- `/beta` — Beta access landing page, same Chrome Design System as main app
- `/api/health` — Health check (returns env-var presence flags)
- `/api/auth/*` — Login, logout, register, profile (Supabase-backed)
- `/api/listings/*` — CRUD for market + service listings
- `/api/loads/*` — Driver/freight load board (open, reserved, in_transit, delivered, cancelled states)
- `/api/providers/*` — Service provider directory
- `/api/orders/*` — Order lifecycle
- `/api/reviews/*` — Review system (linked to completed orders in v2 schema)
- `/api/beta/signup` — Beta signup API (writes to beta_signups table, attempts confirmation email)
- `/api/beta/testers` — Admin beta tester management
- Vercel Speed Insights on all pages
- Security: CSP headers, rate limiting, input sanitization, XSS/injection defense

## In Progress

- Supabase anon key + service role key — need from user (Supabase dashboard → Settings → API); MCP has no access to project pebqmuumwygrpjofdwfy
- Resend domain verification — `sovr1n.com` must be verified in Resend before emails deliver; blocked on user getting DNS access from domain registrant
- Remaining Vercel env vars — SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY not yet set

## Known Problems

1. **Placeholder anon key**: `app/config.js` and `public/app/config.js` have a non-functional SUPABASE_ANON_KEY value. Must be replaced with the real key from Supabase dashboard → Settings → API → "anon / public". Update BOTH files.
2. **Vercel env vars partially set**: SUPABASE_URL, RESEND_API_KEY, EMAIL_FROM are set. Still missing: SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY.
3. **Resend domain not verified**: `sovr1n.com` must be added and DNS-verified in Resend dashboard before beta signup confirmation emails can deliver. Blocked on DNS access from domain registrant.
4. **Orphaned Flutter/Dart files**: `lib/main.dart`, `lib/app_test.dart`, `lib/core/`, `lib/data/`, `lib/domain/`, `lib/ui/`, `pubspec.yaml` — leftover mobile prototype, not used.
5. **Open PR #3** (Vercel Web Analytics bot) — draft, old base SHA. Decide: merge or close.

## Important Files

- `index.html` — Main app (source of truth for Chrome Design System)
- `beta.html` — Beta landing page (project root)
- `public/beta.html` — Beta landing page (public/ copy, both required for Vercel routing)
- `app/config.js` — Frontend config: Supabase URL, anon key (has placeholder), city list, cargo tiers, categories
- `vercel.json` — Deployment config, CSP headers, rewrites
- `supabase/schema.sql` — Full DB schema (users, listings, service_providers, loads, reviews)
- `supabase/migrations/001_marketplace_v2.sql` — V2 migration: profiles, orders, extends listings
- `migrations/001_create_beta_signups.sql` — Beta testing tables
- `lib/supabase.js` — Anon client (reads env vars at runtime)
- `lib/supabase-admin.js` — Service role client (server-side only)
- `lib/security.js` — Rate limiting, sanitization, security headers
- `lib/auth.js` — Auth middleware
- `lib/errors.js` — Error response helpers
- `lib/stripe.js` — Stripe client setup
- `design-preview.html` — Design system component preview (Desert Modern palette — reference only, not production design)

## Environment

Required environment variable NAMES only (never put values here):

- SUPABASE_URL — Supabase project URL (https://pebqmuumwygrpjofdwfy.supabase.co)
- SUPABASE_ANON_KEY — Supabase public/anon key
- SUPABASE_SERVICE_ROLE_KEY — Supabase service role key (server-side only, never expose to frontend)
- STRIPE_SECRET_KEY — Stripe secret key (server-side API routes)
- STRIPE_PUBLISHABLE_KEY — Stripe publishable key (frontend use)
- RESEND_API_KEY — **SET** (sovr1n-production key, sending_access only)
- EMAIL_FROM — **SET** (`noreply@sovr1n.com`)

## Current Objective

Get the beta pipeline fully functional:
1. Apply the three SQL migration files to Supabase in order
2. Confirm Vercel env vars are set
3. Fix `app/config.js` anon key placeholder
4. Wire the `/beta` form to POST `/api/beta/signup`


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
Complete the beta pipeline:
1. Get Supabase anon key + service role key → set in Vercel → update app/config.js
2. Verify sovr1n.com domain in Resend (requires DNS access from domain registrant)
3. Set Stripe keys in Vercel when ready for payments

## Status 2026-11-30 (2): Supabase → Neon migration (fresh start)

Branch arena/a15539cf-sovr1n. The site now runs on Neon Postgres with
first-party email/password + JWT auth. Supabase is fully removed from the
runtime (the paused project + 402-blocked org billing is no longer in the
critical path).

What changed:
- `neon/schema.sql` — complete schema (run once in the Neon SQL Editor).
  Ported from supabase/schema.sql + migrations, with fixes for tables/columns
  the API code always expected but the old schema never had (driver_verification,
  contracts, load_status_history, loads.driver_id/contract_id, users.email +
  password_hash). No RLS: authorization lives in the API layer (requireAuth +
  ownership checks). `npm run db:push` applies it via psql.
- `lib/db.js` — parameterised SQL via @neondatabase/serverless `neon()`.
  `lib/passwords.js` — scrypt hashing. `lib/auth.js` — HS256 JWTs (jsonwebtoken),
  7-day sessions, user resolved from users table per request.
- All 16 API handlers rewritten to SQL (auth/login+register+profile, listings,
  search, loads, update-status, providers, orders, reviews, contracts/generate,
  driver/verify, beta/signup+testers, health). Response shapes unchanged —
  the frontend needed zero changes.
- `test/api.test.js` reworked around an in-memory SQL fake + real
  password/JWT round-trip. 47 tests pass (was 45).
- Env vars: `DATABASE_URL` + `JWT_SECRET` (set in Vercel dashboard; secrets
  never in chat). /api/health reports hasDatabaseUrl/hasJwtSecret.
- `scripts/import-supabase-data.js` — optional later import of old Supabase
  data (beta signups, listings, users, …) once org billing allows reads.
  Imported users get unusable passwords (no Supabase auth carry-over).

USER-ONLY steps to go live on Neon:
1. Create a project at neon.tech
2. Run neon/schema.sql in its SQL Editor
3. In Vercel → Project → Settings → Environment Variables: add DATABASE_URL
   (Neon connection string) and JWT_SECRET (long random string) for
   Production + Preview, then redeploy.

Verification here is limited to tests + build (sandbox cannot reach neon.tech);
final check = a Vercel preview deploy once the env vars exist.

## Status 2026-11-30 (3): Gated posting + business sign-up flow

Branch arena/a15539cf-sovr1n (same PR #41). Posting on Shop owners, Providers,
and the Load board now requires an account: the post CTAs (create-listing and
post-load modules, incl. Marketplace.addLoad) open the sign-in/sign-up modal
with an intent note, and after sign-up or sign-in the user lands on their
profile dashboard (my-profile), which has Add listing / Add load buttons.

Sign-up form: first name, last name, business name, phone, email, password
(>= 6 chars, at least one capital letter — enforced client + server side).
The load-board flow additionally asks the driver's class (car-pickup / hotshot
/ class-b / class-a → users.vehicle_class). Register API now takes
firstName/lastName/businessName/phone/vehicleClass; users table gained
business_name. GET /auth/profile returns the bare profile object (fixed a
wrapper mismatch that made the dashboard render empty after reload).
lib/security.js gained isValidPhone (handlers referenced it but it never
existed). FIXED a regression from the migration: public/app/config.js and
app/config.js had been overwritten with an APP_CONFIG stub, destroying the
const CONFIG (DEFAULT_CITY/CITIES/CARGO_TIERS/CATEGORIES) the whole frontend
depends on — restored both files minus only the Supabase keys. Verified with
a 14-check jsdom UI smoke (gating, class question, validation, dashboard
routing) + 50 API tests.

## Task 4 — Set up this app on Neon
- neon CLI 9.10.0; `neon init -y` wrote `.agents/skills/`, `neon.ts` (postgres + aiGateway, auth off) and the gitignored `.neon` link. The org/project IDs in that link came from the task prompt and were never checked against the Neon API.
- This sandbox cannot reach `*.neon.tech` (egress allowlist), so `neon login` / `link` / `deploy` / `env pull` have to run on the owner's machine (Windows, PowerShell).
- 2026-11-30: on the owner's machine `neon link --project-id floral-glade-26253389` answered "Project not found" (the signed-in Neon account cannot see that ID) and `neon deploy` answered "Multiple projects found" (`.neon` is gitignored, so a fresh clone is not linked). Open question: which Neon account/project is the right one — `neon me` / `neon projects list` on that machine decides it. Plain `neon link` (no flags) shows a picker and can create a project.
- Wiring per the agent skills: `pg` + `attachDatabasePool` (@vercel/functions, Fluid compute) in `lib/db.js`, pooled `DATABASE_URL` for traffic, `DATABASE_URL_UNPOOLED` for schema changes; `lib/ai-gateway.js` -> `${NEON_AI_GATEWAY_BASE_URL}/v1/chat/completions` and `/v1/models`; `/api/ai/describe` + "AI draft" buttons (hidden until `/api/health?deep=1` says the gateway answers).
- Setup scripts (plain Node, work on Windows — no bash, psql, or openssl):
  - `node scripts/db-push.js` — applies `neon/schema.sql` over the direct connection; atomic, safe to re-run.
  - `node scripts/add-jwt-secret.js` — adds a random `JWT_SECRET` to `.env.local` (never prints it; never replaces one).
  - `node scripts/verify-wiring.js --real` — sign-up, sign-in, profile, listings, load board, providers, dashboard, orders, reviews, and an AI draft through the real handlers against the services in `.env.local`; removes its two test accounts and their rows. Without `--real` it falls back to local stand-ins (needs `npm i --no-save embedded-postgres`).
  - `node scripts/serve-api.js` (`npm run dev:api:real`) — the real `/api` handlers on :8788 against `.env.local`; run `npm run dev` with `DEV_API_PORT=8788` beside it for the whole app locally.
- `GET /api/health?deep=1` asks each service once (cached 30 s) and reports yes/no plus a reason: `not_configured`, `unreachable`, `schema_missing`, `token_rejected`, `model_not_in_catalog`, `paid_plan_required`.
- AI Gateway needs prepaid credits (card + credits on the Neon org Billing page, any plan; $5 minimum, requests stop under a $2 balance). Until then every model is disabled and the "AI draft" buttons stay hidden; the rest of the site is unaffected. Region must be one of aws-us-east-1 / aws-us-east-2 / aws-eu-central-1 / aws-ap-southeast-1 (Vercel functions run in iad1, so aws-us-east-1 is the closest).
- Status of the owner-side steps: see "2026-12-02: going live on Neon" at the end of this file.
- Build note: Astro 7 needs Node >= 22.23.4. Vercel builds on 24.x. This sandbox ships 22.22.3, so here put a newer Node first on PATH before `npm run build` (`npm install node@24 --prefix ~/.local/node24`, then `PATH=~/.local/node24/node_modules/.bin:$PATH`). The earlier `node` devDependency that worked around this was removed: it made every install download a second Node and made Vercel build with it.

## 2026-11-30 (4): the migrated handlers were wrong against real Postgres — fixed
What happened: the first migration commit (fe76b74) rewrote the handlers and tested them against an in-memory SQL fake. An automated review on PR #41 pointed out that the fake accepted SQL Postgres rejects. Checked against a real Postgres: every browse endpoint (`/api/listings`, `/api/loads`, `/api/providers`) answered 500 ("could not determine data type of parameter $1"), and several handlers had drifted from the request/response shapes on `main` (orders POST/PUT gone, load edit rejected the form's own fields, `page` ignored, `vehicleType` and the description labels changed, update-status moved to POST, dashboard listings lost price/description).
What changed:
- Handlers for listings, loads, providers, orders, reviews, and profile are now ports of the versions on `main` with only the data access swapped for SQL. Optional filters and partial updates are built with `sql` fragments (`lib/db.js`), ids are checked with `isUuid` before they reach a UUID column.
- The SQL fake is gone. `test/api.test.js` runs every handler against a real Postgres through `pg` (`test/helpers/database.js`: `TEST_DATABASE_URL`, or the `embedded-postgres` package when installed; otherwise those tests are skipped and say so).
- `scripts/verify-wiring.js` covers the same endpoint families, so the owner's `--real` run against Neon would fail on that class of bug.
- `Auth.getToken()` added (it was called by three helpers but never defined, also on `main`).
Rule for future work here: SQL changes are not done until `npm test` has run with a real Postgres (`npm i --no-save embedded-postgres` first) — a run that reports skipped database tests proves nothing about SQL.
Known, not addressed (pre-date this branch): CI's `test` job and the Dependency Audit job stop at `npm audit` on `main` too (GHSA-mrhx-c7xc-m3w5: zod < 4.6.6 under `@vercel/blob` -> `@vercel/oidc` -> `@vercel/cli-config`, pulled in by the `vercel` CLI devDependency), so CI never reaches build or tests. Dependabot PR #39 does not clear it (checked: both audits still fail on its lockfile); `npm audit fix` without `--force` changes nothing; an `overrides` entry for that nested zod would. `.github/workflows/ci.yml` has no Postgres, so the database tests would be skipped there anyway. Both need the owner's go-ahead.

## 2026-12-02: going live on Neon
Seen from the sandbox (Vercel connector, names and timestamps only — values are stored as Sensitive and never read):
- 2026-11-30 21:12 UTC: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN`, `JWT_SECRET` (plus the CLI's `NEON_BRANCH`, `NEON_BRANCH_ID`, `NEON_FUNCTION_HOST_SUFFIX`) were added to the Vercel project, target Production only. So on the owner's machine `neon link` wrote `.env.local` and `scripts/add-jwt-secret.js` ran. Preview deployments do not have these variables.
- Not visible from here: whether `scripts/db-push.js` ran (tables) and the output of `scripts/verify-wiring.js --real`.
- Before the merge, production still ran the Supabase-era code from `main`; all Supabase projects are INACTIVE and the browse endpoints on www.sovr1n.com failed.
- With the variables in place, the agreed condition for merging PR #41 is met (variables first, then merge). Checks run on this code before merging: `npm test` 153/153 on a real Postgres, `npm run build`, and the built page driven against the real handlers (31/31). None of that ran against Neon itself.
After the merge:
- `GET https://www.sovr1n.com/api/health?deep=1` is the first thing to read: `database.reason: schema_missing` means `node scripts/db-push.js` has not been run against this database; `unreachable` means the connection string or network; `aiGateway.reason: paid_plan_required` means no AI Gateway credits (expected until the owner buys some; the "AI draft" buttons stay hidden).
- The sandbox can only send GET requests to the live site, so sign-up, sign-in, and posting on production have to be tried by the owner (or with `node scripts/verify-wiring.js --real` on a machine that has `.env.local`). Results of the post-merge checks are recorded in the PR #41 comments.
- The old `SUPABASE_*` variables are still in Vercel. Nothing reads them. Removing them is the owner's call (a deleted Sensitive value cannot be shown again; the later data import needs the service key).


## Dec. 2 launch pass (local preview)

Based on GitHub main e6bd339 (Neon). Frank's homepage sketch and exact mission are in the isolated Windows preview. City requests use an additive Neon table and header-protected aggregate counts. Live health reported database OK and optional AI Gateway credits required. No deployment or provider writes were made.

## Status 2026-12-10 (site sweep)

- Full consistency/bug sweep applied on served user-facing pages: homepage pricing copy aligned to 2% on completed transactions (no monthly/subscription fees) in src/pages/index.astro; contract generator pricing aligned to 2%/98% in pi/contracts/generate.js.
- public/beta/admin.html and public/beta/city-requests.html restyled to match main dark Chrome header/footer/wordmark feel while preserving admin/CRM behavior.
- Legacy index.html cleaned of stale 10%/lowercase branding and Jason Manuel founder-schema text; design-preview.html relabeled as internal SOVR1N reference.

## Status 2026-12-13 (audit fixes, branch claude/project-thread-j96evs)

- Brought the 2026-12-10 local copy/brand pass onto GitHub (13 files: SOVR1N casing, 98%/2% driver wording, single wordmark, design-preview fonts, legacy index.html footer/pricing). It had only existed uncommitted on the owner's PC.
- CI unblocked: `overrides` pin `tar ^8.1.8` and `zod ^4.6.7`; the `vercel` CLI devDependency was removed (its tree carried most high advisories; `npm run deploy` now uses `npx vercel@latest --prod`). `npm audit --audit-level=high` passes for both prod-only and full trees.
- CI now installs `embedded-postgres` before `npm test`, so the database tests run instead of skipping. 163/163 pass locally on a real Postgres. Two tests were stale against owner-approved changes (2% fee; business name/phone optional at sign-up) and were updated to match.
- `vercel.json` CSP no longer allows `*.supabase.co`. Security workflow moved to Node 24.
- Brand: legacy index.html FAQ now names Frank Hernandez as founder (was Chaotically Organized AI). package.json renamed `sovr1n`, DESIGN.md title SOVR1N. LICENSE untouched (owner's legal call).
- AGENTS.md no longer spells out the prohibited personal details; the rule is kept in general terms. They remain in git history; removing them from history needs a force-push and is the owner's call.

## Status 2026-12-13 (2): Dec 12 meeting changes (same branch, PR #45)

- **Deploy order:** run `node scripts/db-push.js` against production BEFORE this code deploys. `lib/auth.js` now selects new `users` columns (username, display_as, bio, avatar_data); without the schema push every signed-in request fails.
- Schema (appended to `neon/schema.sql`, idempotent): users.username (unique, case-insensitive), display_as, bio, avatar_data; listings.details JSONB; loads.equipment_type; new `equipment` and `suggestions` tables; unique conversation pair + message index.
- New APIs: `/api/users/[id]` (public profile, no email/phone), `/api/users/avatar` (GET image / PUT data URL ≤300KB / DELETE), `/api/messages` (list, thread `?with=`, send), `/api/equipment` (fleet; only Economy and Pickup classes accepted), `/api/suggestions` (public POST, admin GET).
- Sign-up: email + password, plus at least one of full name, business name, or username. Usernames and business names go through `lib/profanity.js`. Members choose how posts show (name, business, username).
- Frontend: homepage "(sovereign)" line, card-style directory buttons with generic icons, suggestions box, transparent wordmark (old PNG had a white background). Separate Market (items) and Services forms with a permanent tips box; "Add to load board" shown disabled. Poster names on listings, loads and fleet open the public profile; Contact buttons open real direct messages (`public/app/people.js`). Profile header has an Edit / View live menu, avatar upload (resized to 256px JPEG in the browser), and a My fleet group. Transportation is split into "Ship something" and "Transporters"; Hotshot and Commercial show "Coming later"; board has an equipment-type filter; load form has an equipment type and an "approximate is fine" weight tip.
- Fixed a pre-existing styling bug: the `<style>` block in `src/pages/index.astro` was Astro-scoped, so nothing rendered by JavaScript (listing cards, detail panel, chat, toasts) got its styles in production. It is now `<style is:global>`. Rules in `public/marketplace.css` that target static markup in index.astro are prefixed with `body` to beat Astro's scoped margin/padding reset.
- Verified: 195/195 tests on embedded Postgres; build passes; browser walk-through on a local stack (register by username, post item, add equipment, open poster profile, send message, avatar upload) with no page errors.

## Status 2026-12-14

- Production database schema now matches the Dec 12 code; listings, equipment, loads and public profiles work on www.sovr1n.com.
- `main` = 6b9ac2c (Dec 12 meeting build, PR #45). Production deploys from main.
- Database is Neon (branch `br-odd-voice-be3ylqm1`); Supabase is no longer used by the app. The architecture notes above that mention Supabase are stale.
