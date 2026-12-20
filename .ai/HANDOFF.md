# AI HANDOFF

## Session 2026-12-20 (3) (Claude, branch claude/project-thread-5juo1w): beta go-ahead check

**Why:** find what still blocks Frank's beta go-ahead.

**What changed:** `api/health.js` deep check now also reports whether the newest schema pieces exist (`REQUIRED_SCHEMA`: `users.contact`, `events`), read-only via information_schema; reason `schema_outdated` with a `missing` list. Add a line to `REQUIRED_SCHEMA` whenever schema.sql gains something a route needs. `api/providers/[id].js` returns `poster` instead of the legal name. Tests updated.

**Facts:** production deploy b05f69f READY; deep health `database ok`, AI Gateway `model_not_in_catalog` (fix with the `AI_MODEL` env var, owner's call). Runtime errors (Vercel) prove `users.contact` was missing on Dec 19. The production Neon branch is not visible to this session's Neon connector. `npm ci` works on npm 11; fails only on npm 10.

**Verification:** `npm test` 219/219 (non-root, embedded Postgres). `npm run build` passes.

**Not done:** no db:push, no env change, no live sign-up, no merge.

## Session 2026-12-20 (2) (Claude, branch claude/stoic-cerf-lws98j): audit + docs refresh

**Why:** Jay asked for a full audit of what is done, what is open, and what changed in the last 48 hours.

**What changed:** `.ai/` docs only, no code. PROJECT_STATE gained a reading guide, an audit snapshot, and a HISTORICAL banner over the Supabase-era block; Dec 15/18/20 sections now say merged. TODO gained an audit block (blocking, decisions, stale items closed).

**Facts established (git + GitHub + GET probes of production):**
- main = 9a867bb. PR #50 (Dec 18), #51 (Dec 18), #52 (Dec 20) merged. Draft #48 still open. Dependabot #39/#44/#46/#47 closed unmerged.
- Production: health deep check database OK; listings 200; events 200 `[]`; AI Gateway `model_not_in_catalog`.
- Earlier docs said the Dec 18 and Dec 20 PRs were unmerged; they were wrong.

**Unverified (do first next session):** `db:push` on production after #50 (use a write, not a GET); `npm ci` on main; whether Frank gave go/no-go.

**Not done:** no code, schema, or deployment changes. No PR comments.


## Session 2026-12-20 (Claude, branch claude/project-thread-gullau)

**Why:** Frank emailed Dec 20 (UTC) that the Services page still told providers there's a 2.6% fee; Services is meant to be a directory with contact info and example prices, not a place to book or pay. He supplied the replacement sentence.

**What changed (src/pages/index.astro only):** Service Providers banner copy (Frank's sentence, verbatim); removed the `[data-fee-calc]` box and the "SOVR1N fee: 2.6%" footnote from the Offer a service form, replaced by a directory note; FAQ "What fees do sellers pay?" now says only the Market form shows the breakdown. fees.js untouched (it skips pages with no box).

**Left alone on purpose (owner to decide):** the "I accept cash" checkbox and its "no SOVR1N fee" note on the service form, the "BOOK HOW FAR AHEAD?" label, the "RATE" label (Frank says "example prices"), About "$2 quarterly to unlock sales and services", Terms "Platform Fee".

**Found:** `npm ci` fails on main: package-lock.json is out of sync with package.json after the Dec dependabot merge (#51), e.g. missing @vercel/functions@3.13.0. `npm install` works.

**Verification:** `npm run build` passes and dist/index.html carries the new copy with no service fee box. fees + launch tests 19/19. Full suite not run (needs a non-root user for embedded Postgres).


## Session 2026-12-18 (Claude, branch claude/project-thread-hzczkh)

**Why:** Dec 17 call with Frank (Gemini notes) and Jay's two-page beta approval packet the same night. Frank reviews by Sunday Dec 20.

**What changed:** see PROJECT_STATE "Status 2026-12-18". Commits: nav (back button), fees (reverse mode), listings (ZIP/radius + no legal names in public responses), profile (contact links, private by default), brand (Frank's logo), then About copy, cash option, take-down, and the Community Calendar (calendar.js, api/events, lib/events.js, events table).

**How navigation works now:** `Nav.commit(module, id)` is called by `App.openModule` (push, or replace when the screen is the same, `Nav.replaceNext` is set, or an overlay entry is on top). Overlays call `Nav.overlayOpened(kind)` and user closes go through `Nav.dismiss(kind, close)`, which steps back if the overlay owns the top entry. `Nav.restoring` stops commits while redrawing for Back/Forward. Internal code that closes an overlay before opening a screen must use the visual helpers (closeDetailView, Auth.closeAllModals), never history.back(), or the async back races the next push.

**Verification:** `npm test` 208/208 (non-root user, embedded Postgres). `npm run build` passes. Browser check on the Vercel preview (see PR).

**Not built:** cash disclaimer (owner decision), seller pass, distance filter, FAQ text from Proton.



## Session 2026-12-15 (Claude, branch claude/project-thread-sr8jjy)

**Why:** Frank's final installment waits on beta readiness. On Dec 14 Jay told Frank by email the fee goes 2% -> 2.6% and that sellers get a calculator on the Market and Services forms showing Stripe 2.9% + 30c, SOVR1N 2.6% and take-home, with fees spelled out in the FAQ and terms.

**What changed:**
- New `public/app/fees.js` (UMD: `window.Fees` in the browser, `module.exports` in Node). `RATES`, `breakdown(price)` (each fee rounded to the cent, seller gets the remainder so parts always sum to the price), `platformSplit(amount)` for the delivery contract, and auto-wiring of every `[data-fee-calc]` box to its `data-price-input` (and optional `data-unit-input`).
- `src/pages/index.astro`: calculator box under the price on both posting forms; loads `app/fees.js` before `app.js`; all "2%" copy -> 2.6%, drivers keep 97.4%; Terms "Platform Fee" adds the Stripe processing line; FAQ gets "What fees do sellers pay?" with the $20 example.
- `public/marketplace.css`: `.fee-calc*` styles.
- `api/contracts/generate.js`: uses `platformSplit` from fees.js (2.6%); `test/api.test.js` expectations updated to 2.60 / 97.40; new `test/fees.test.js`.
- `public/app.js` contract math -> 2.6%; dead `getPricing()` no longer claims 10% and monthly fees. Legacy root `app.js` and `index.html` got the same text edits only (not deployed).
- Root `app/` was NOT given fees.js: it has drifted from `public/app/` and is not served.

**Verification:** `npm test` 202/202 (run as a non-root user; embedded Postgres refuses root). `npm run build` passes. Browser check could not run here (no Chromium download); check the Vercel preview.

**Open:** cash option and its fee/dispute handling (Frank to decide), sales tax (CPA), Stripe Connect checkout not built.


## Session 2026-12-07 (Codex/agent, branch cipher/sovr1n-frank-launch)

**What changed (this session):**
- Homepage auth UI (`src/pages/index.astro`): login modal now uses a same-size full-width Sign Up button (secondary) below Sign In; SOVR1N capitalization fixed in modal copy. Register modal keeps existing fields but only First/Last name, Email, Password are required; Business name/Phone marked optional (no `required`); added grey note under name: "Your name will only be used during transactions. You can add a screen name later for privacy"; added Show/Hide password toggle on login and register password fields.
- Auth logic: `public/app/auth.js` and `app/auth.js` updated for optional business/phone, password toggle handlers, and matching validation; register payload still sends optional fields when present.
- API: `api/auth/register.js` now requires only firstName, lastName, email, password (businessName/phone optional; phone validated only if provided).
- Pricing copy (user-selected option C): removed monthly-fee messaging and set platform fee to **2% on completed transactions** across board in `src/pages/index.astro`, `index.html`, `app.js`, `public/app.js` (including contract/pricing text). No monthly subscription copy.
- Rentals: added a simple "Rentals (coming soon)" module in `src/pages/index.astro` and wired `App.openModule('rentals')` + profile Rentals action in `app/marketplace.js` and `public/app/marketplace.js` (user said rental page edit was unavailable; placeholder created).
- Branding/casing: normalized visible "SOVR1N" capitalization across touched pages/components (`src/pages/index.astro`, `src/pages/beta.astro`, `src/pages/beta-signup.astro`, `beta.html`, `public/beta.html`, app JS copy). URLs/emails/asset filenames intentionally left lowercase.
- Compliance: replaced `image-sitemap.xml` content to remove prohibited legacy brand/domain references (a former client's brand and domain); now points to sovr1n.com assets only.

**Verification:**
- `npm run build` passed (Astro static build, 3 pages).
- `npm run test` did NOT fully pass in this environment: `test/api.test.js` and `test/neon-wiring.test.js` failed to load due missing `@neondatabase/serverless` module in local env; 21 other tests passed before run ended (environment/dependency issue, not asserted as code regression).

**Notes / follow-ups:**
- `beta.html` and `public/beta.html` kept identical.
- Did not touch secrets/config values.
- User-confirmed decisions this session: pricing = 2% across board, no monthly fees; keep existing signup fields but only name/email/password required; SOVR1N caps everywhere; make rental page placeholder.
- Remaining: confirm live runtime/API behavior with real env; confirm copy/UX on deployed preview; decide if root `index.html` should be kept in sync long-term or treated as legacy.

## Session 2026-11-24 (Claude, branch fix/sovr1n-cors-wildcard)

Static security audit flagged wildcard CORS on three authenticated API routes. Fixed:

- Added `lib/cors.js` — `applyCors(req, res, { methods })` sets `Access-Control-Allow-Origin` only when the request's `Origin` matches an allowlist (`https://sovr1n.com`, `https://www.sovr1n.com`, plus `http://localhost:3000` when `NODE_ENV !== 'production'`), handles the `OPTIONS` preflight itself, and returns `false` so the caller returns early.
- `api/orders/index.js`, `api/orders/[id].js`, `api/reviews/index.js` — replaced the three manual `res.setHeader('Access-Control-Allow-Origin', '*')` blocks with `if (!applyCors(req, res, { methods: '...' })) return;`.
- No new env vars, no schema changes, no other routes touched. `node --check` passes on all three edited route files.

If a future route needs CORS, import `applyCors` from `lib/cors.js` rather than hand-rolling headers again — keeps the allowlist in one place.

## Profile and transportation wireframes

The three wireframes are implemented in `src/pages/index.astro`, `public/marketplace.css`, and `public/app/marketplace.js` (mirrored in `app/`). The PDF-embedded wordmark is `public/sovr1n-wordmark.png`. The board uses an optional cargo-tier filter on the existing loads API. The profile dashboard is an opt-in view of the authenticated profile API and queries records by the authenticated user. Existing load records retain their stored tiers. Production API health and the four-class mapping need confirmation in preview.

## Nov 11 meeting follow-up

The transcript asked for visual polish and did not specify a redesign or checkout requirements. The homepage changes are in `src/pages/index.astro`, the deployed Astro source. Existing marketplace buttons and city selector retain their handlers. Verify the homepage and beta links on mobile and desktop before promoting a preview. Stripe onboarding remains with the owner. Use Vercel logs to investigate the three failing production browse APIs separately.

## Session 2026-11-12 (Claude, branch claude/project-thread-se0edh)

Beta-readiness audit and fixes, delivered as a draft PR. Nothing merged or deployed.

- Homepage launch banner said "We go public in 2 days" counting down to Oct 8; past that date it showed "go public in moments" next to "We are live". Replaced with static public-beta copy and removed the countdown script and timer.
- Beta admin page called /api/beta/testers/<id> for activate/remove. No such Vercel route exists (only api/beta/testers.js), so both 404'd. Now calls /api/beta/testers?id=<id>, which testers.js already reads.
- Beta admin "Send survey" posted to /api/beta/send-survey, which was never built. It now shows a plain "not set up yet" message instead of failing.
- Sitemap listed pages that don't exist (/about, /terms, /faq, /signin, /signup, /api, /app) and the admin page. Now lists only /, /beta, /beta-signup on www. robots.txt trimmed the same way; Sitemap line points to www.
- Contract text said "Driver receives 100% of delivery fee" while the math pays 90%. Text now matches the math (app.js and public/app.js, still identical).
- package-lock.json was out of sync with package.json (npm ci failed). Added only the two missing entries (astro's nested @types/node and undici-types); npm ci --dry-run passes.
- Separate flagged commit: /beta quote changed from "Founder — Chaotically Organized AI" to "Founder — sovr1n" in all three copies. Owner decision.

Open for the owner (see TODO): founder lines and COAI alternateName in homepage JSON-LD/FAQ, /beta footer copyright, no privacy policy, "legally binding" contract claims, check /api/health env flags, PR #22 (admin-auth hardening + stricter CI) still open.


Last Updated: 2026-10-10
Agent: Claude Sonnet 4.6 (claude-sonnet-4-6)
Machine: Vercel Remote (cloud session, ephemeral container)
Branch: main (PR #17 merged 2026-10-08; squash SHA 077f305)
Active feature branch: claude/marketplace-schema-layout-0emf5a

## What Was Done This Session

Migrated the frontend to Astro static build per explicit user request.

### Astro Migration (commit 9152357)

- Installed `astro` v7.3.5 and `@astrojs/vercel` v11.0.11 (these were already in node_modules from previous session; package.json/package-lock.json updated)
- Created `astro.config.mjs` with `output: 'static'` and Vercel adapter
- Created `src/pages/index.astro` from `index.html` (wrapped with `---\n---\n` frontmatter)
- Created `src/pages/beta.astro` from `beta.html`
- Created `src/pages/beta-signup.astro` from `public/beta-signup.html`
- Added `is:inline` attribute to all inline and local `<script>` tags in `index.astro` so Vite/Rolldown does not attempt to bundle them
- Copied `app/*.js` and `app.js` to `public/app/` and `public/app.js` respectively — Astro's publicDir is `public/`, so files there are served at the same `/app/...` paths the HTML already references
- Added `dev`, `build`, `preview` scripts to `package.json`
- Added `dist/` and `.astro/` to `.gitignore`
- Build verified: `astro build` → 3 pages (`/`, `/beta/`, `/beta-signup/`), 0 errors
- PR #10 updated with new title + description

### Beta-signup page (commit cfade75, previous session)

- `public/beta-signup.html` Phase 1: new hero copy, 5-field form, QR code section, wired to `/api/beta/signup`

## Important Architecture Note (Astro)

The project now has a dual layout:
- `index.html`, `beta.html`, `public/beta.html` — original HTML files, kept for reference
- `src/pages/*.astro` — Astro pages (these are what Vercel deploys via `astro build`)
- `app/*.js` at root AND `public/app/*.js` — BOTH exist; `public/app/` is the canonical version for Astro builds

**When editing JS scripts** in `app/`, edit BOTH `app/config.js` AND `public/app/config.js` (same duplication rule as `beta.html` / `public/beta.html`). Or better: consolidate to `public/app/` only (see TODO.md).

**Vercel deployment flow** (once Vercel is configured):
1. Vercel runs `npm run build` → `astro build`
2. Astro outputs to `.vercel/output/static/` (pages + public/ assets)
3. Vercel deploys static files from `.vercel/output/static/`
4. `api/` serverless functions are deployed by Vercel independently

## What Was Done This Session (Oct 6)

- **Wired /beta form to API** — `beta.html`, `public/beta.html`, `src/pages/beta.astro` submit handler now POSTs JSON to `/api/beta/signup` (loading state, error handling, success state preserved)
- **API role validation fix** — `api/beta/signup.js` `validRoles` updated from `['customer','driver','shop-owner']` to `['customer','driver','service_provider','load_board','seller','other']` to match the form's `<select>` values
- **API problem field made optional** — `problem` removed from required-field check (form's note field maps to it; defaults to 'N/A' when empty)
- **Email URL fix** — `api/beta/signup.js` now uses `req.headers.host` to build base URL (was hardcoded to `https://sovr1n.com`; now works on preview deployments)
- **is:inline added** to `<script>` tag in `src/pages/beta.astro`

## What Was Done This Session (Oct 10)

- **Supabase schema applied** — User ran all three SQL files manually in Supabase SQL Editor:
  1. `supabase/schema.sql` (base tables + RLS + triggers)
  2. `supabase/migrations/001_marketplace_v2.sql` (profiles, orders, extended listings)
  3. `migrations/001_create_beta_signups.sql` (beta testing tables; `problem` column made nullable)
- **Vercel env vars (partial)** — Set via Vercel MCP for production + preview + development:
  - `SUPABASE_URL` = `https://pebqmuumwygrpjofdwfy.supabase.co`
  - `RESEND_API_KEY` = new `sovr1n-production` key (sending_access only) created in Resend
  - `EMAIL_FROM` = `noreply@sovr1n.com`
- **Resend integration** — `api/email/send.js` already wired to Resend API (done prior session, PR #19)

## What Is Not Finished

- **Supabase keys** — Anon key + service role key not yet retrieved; Supabase MCP has no access to project pebqmuumwygrpjofdwfy. User must go to https://app.supabase.com/project/pebqmuumwygrpjofdwfy/settings/api and paste both keys.
- **Vercel env vars** — SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY still need to be set.
- **app/config.js anon key** — placeholder in `app/config.js` + `public/app/config.js` must be replaced once anon key is available.
- **Resend domain verification** — `sovr1n.com` must be verified in Resend before beta emails deliver. Blocked on user getting DNS access from domain registrant.
- **GitHub Actions billing** — free tier minutes exhausted. Fix at https://github.com/settings/billing
- **app/ duplication** — `app/` at root and `public/app/` are duplicates (low priority)

## EXACT NEXT STEPS

1. **Fix GitHub Actions** — go to https://github.com/settings/billing (minutes exhausted)
2. **Configure Vercel build** — in Vercel dashboard → sovr1n project → Settings → General: Build Command `npm run build`, Output Directory blank (adapter handles it)
3. **Apply Supabase schema** — in Supabase SQL Editor for project `pebqmuumwygrpjofdwfy`:
   a. Run `supabase/schema.sql`
   b. Run `supabase/migrations/001_marketplace_v2.sql`
   c. Run `migrations/001_create_beta_signups.sql`
4. **Fix app/config.js anon key** — get real key from Supabase dashboard → Settings → API; update BOTH `app/config.js` AND `public/app/config.js`
5. **Set Vercel env vars** — SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY
6. **Integrate Resend email** — `api/email/send.js` is a stub; Resend MCP available

## Warnings

- **NEVER** add the former real-estate third party's identity or brand to any file — see AGENTS.md for the explicit prohibited values list.
- **NEVER** apply a service role key or any secret value to `app/config.js` or `public/app/config.js` — they are loaded client-side. Only the anon/public key goes there.
- `public/beta.html` and `beta.html` must always be kept in sync.
- `app/config.js` and `public/app/config.js` must always be kept in sync (or consolidate to `public/app/` only).
- Do not change the Chrome Design System (--surface-0: #0a0a0f, --warm: #4a9eff, Space Grotesk + Inter) without explicit instruction.
- `is:inline` is required on all local `<script>` tags in `.astro` files — Astro/Vite will try to bundle them otherwise.

## What Was Done This Session (Oct 8)

### SOVR1N Metallic Logo (PR #17, merged squash SHA 077f305)

User provided the official metallic chrome-blue SOVR1N serif logo as an image file.

- `public/logo-dark.png` — metallic SOVR1N text on black background (used for dark site theme)
- `public/logo-light.png` — metallic SOVR1N text on white background (available for light contexts)
- `src/pages/index.astro` — nav header logo changed to `<img src="/logo-dark.png" style="height:32px">`, hero H1 changed to `<img src="/logo-dark.png" style="height:clamp(56px,12vw,88px);filter:drop-shadow(0 0 32px rgba(74,158,255,0.35))">` 
- `src/pages/beta.astro` — nav header and footer logos changed to `<img src="/logo-dark.png">`
- `beta.html` — nav header and footer logos changed to `<img src="/logo-dark.png">`
- `public/beta.html` — synced with `beta.html` (identical)

Horizontal role box wording (Market: Shoppers/Shop owners, Services: Customers/Providers, Transportation: Drivers/Loads) was confirmed already correct in `src/pages/index.astro` — no changes needed.

CI failures on PR #17 were pre-existing GitHub Actions billing exhaustion (all jobs complete in 2–4 seconds impossibly fast). User requested merge-skip-CI; PR was converted from draft to ready and squash-merged.

## Key Commits on Branch

- `0171ee5` — feat: add SOVR1N metallic logo; replace text logos across all pages
- `ef72f51` — chore: update .ai docs — PR #10 merged, next steps updated
- `9152357` — feat: migrate frontend to Astro static build
- `cfade75` — feat: update beta-signup page — streamlined form, new hero copy, QR code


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

## Dec. 2 launch preview handoff

Use isolated worktree `sovr1n-frank-launch`. Apply only the launch patch onto the verified GitHub main lineage. Do not push the preceding local source-mirror commit or old checkout. See `docs/launch-pass.md`. Browser fixtures verified state gating, city request, private count, commercial load, and direct sign-in to profile. No production writes.

## Session 2026-12-10 (Codex, temp worktree C:\Users\blunts\AppData\Local\Temp\sovr1n-origin-ui, origin/main)

- Full consistency/style/color/bug sweep requested across site pages.
- Fixed pricing inconsistencies to 2% on completed transactions (no monthly/subscription): src/pages/index.astro (two 10% strings -> 2%), rebuilt dist; pi/contracts/generate.js corrected from 10%/90% and contradictory notes to 2%/98% across the board.
- Restyled exposed admin pages to match main dark Chrome header/footer/wordmark feel while preserving behavior: public/beta/admin.html, public/beta/city-requests.html (noindex retained, existing API/admin JS hooks preserved).
- Cleaned legacy index.html stale branding/pricing (lowercase sovr1n/10% copy) and removed Jason Manuel person founder schema; kept FAQ founder answer aligned to Chaotically Organized AI. design-preview.html relabeled as SOVR1N internal reference.
- Verification: 
pm run build passed (3 pages), 
ode --check api/contracts/generate.js passed, 
ode --test passed (40 pass / 0 fail / 40 skipped). eta.html and public/beta.html remain identical.
- Not changed: local C:\Users\blunts\Desktop\projects\sovr1n-main diverged/untracked files untouched; repo metadata DESIGN.md/package.json/LICENSE still contain legacy Sourc'n/Jason Manuel text (non-page).

## Session 2026-12-13 (cloud, branch claude/project-thread-j96evs)

- See PROJECT_STATE "Status 2026-12-13". Local reproduction of CI: `npm ci && npm audit --omit=dev --audit-level=high && npm run build && npm i --no-save embedded-postgres@19.0.0-beta.20 && npm test`. embedded-postgres refuses to run as root; run tests as a normal user.
- The owner's temp worktree (Windows `%TEMP%\sovr1n-origin-ui`) has a broken `.git` pointer to `Desktop\projects\sovr1n-main`; its changes were copied by file, CRLF normalized. After this merges, that worktree can be discarded.

## Session 2026-12-13 (2) (cloud, same branch) — Dec 12 meeting build

- See PROJECT_STATE "Status 2026-12-13 (2)" and DECISIONS "Dec 12 meeting decisions". Deploy needs `db-push` first.
- To try the whole app locally: start embedded Postgres, apply `neon/schema.sql`, set DATABASE_URL and JWT_SECRET, run `node scripts/serve-api.js`, and serve `.vercel/output/static` with `/api` proxied to it. Run as a non-root user.
- index.astro's main `<style>` is now global. If you add styles for static markup in index.astro to `public/marketplace.css`, prefix them with `body` or Astro's scoped reset (`margin:0;padding:0`) wins.

## Session 2026-12-14 (Claude, via owner's laptop) — production DB fix + merge to main

- Production 500s since Dec 13 (`column "username" does not exist`, `relation "equipment" does not exist`) were the Dec 12 code running before its schema push.
- Root cause of the delay: production `DATABASE_URL` (Vercel, sensitive, unreadable) points to Neon branch `br-odd-voice-be3ylqm1`. The owner's `C:\Users\blunts\sovr1n\.env.local` has the same target. Earlier attempts used `Desktop\projects\sovr1n-main`, whose `.env.local` was re-pointed by `neon link` at the empty project `floral-glade-26253389`.
- Applied `neon/schema.sql` at 6b9ac2c to the production DB in one implicit transaction. Row counts unchanged (users 5, listings 2, loads 0). New columns/tables present.
- Verified live: /api/listings, /api/equipment, /api/loads, /api/users/[id], /api/health all 200. Sign-up not exercised.
- `main` fast-forwarded d2473f1 → 6b9ac2c (same commit production was already serving from the branch). No code changed.
