# PROJECT DECISIONS

## Decision 001

Date: 2026-09-26
Decision: Adopt Chrome Design System as the single visual identity
Reason: Original "Desert Modern" (Bebas Neue / Barlow, sand/clay palette) was replaced with a dark-theme Chrome-blue system matching an approved Vercel preview. The approved look: --surface-0: #0a0a0f, --warm: #4a9eff, Space Grotesk + Inter fonts, gradient logo text. All pages (index.html, beta.html, public/beta.html) now use this system.
Files affected: index.html, beta.html, public/beta.html, design-preview.html (reference only)
Status: Active — do not revert or introduce a competing palette

---

## Decision 002

Date: 2026-09-26
Decision: Permanently remove all references to the former real-estate third party (see AGENTS.md for the explicit list of prohibited values)
Reason: Explicit and permanent instruction from the project owner: this project has no affiliation with that party. The project belongs to Frank Hernandez (founder) and Jason Manuel (developer) under Chaotically Organized AI.
Files affected: index.html (purged), .well-known/llms.txt (sanitized), robots.txt (sanitized).
Status: Active — permanent constraint, no exceptions. Full prohibition list is in AGENTS.md.

---

## Decision 003

Date: 2026-09-26
Decision: Duplicate beta.html to public/beta.html for Vercel routing reliability
Reason: Vercel merges `public/` directory content into the web root alongside project-root files. Having beta.html only at the project root was insufficient — a stale `public/index.html` was interfering. Both copies must stay in sync.
Files affected: public/beta.html (added), public/index.html (deleted)
Status: Active — keep both beta.html and public/beta.html identical on every update to the beta page

---

## Decision 004

Date: 2026-09-26
Decision: Static vanilla HTML/JS frontend, no framework
Reason: Project started as a static Vercel deployment. No React/Vue/Next.js build step. Pages are raw HTML files with inline or side-loaded JS. Supabase-js and Stripe.js are loaded via CDN or npm in API routes only. Frontend config is app/config.js loaded as a plain script tag.
Files affected: All .html files, vercel.json (framework: null)
Status: Active — do not introduce a frontend framework without explicit instruction

---

## Decision 005

Date: 2026-09-26
Decision: Supabase schema split into three migration files applied in order
Reason: Schema evolved over time. The correct application order is:
  1. supabase/schema.sql — base tables (users, listings, service_providers, loads, reviews)
  2. supabase/migrations/001_marketplace_v2.sql — adds profiles, orders, extends listings
  3. migrations/001_create_beta_signups.sql — beta testing tables (separate concerns)
Files affected: supabase/schema.sql, supabase/migrations/001_marketplace_v2.sql, migrations/001_create_beta_signups.sql
Status: Active — schema not yet applied to Supabase project pebqmuumwygrpjofdwfy

---

## Decision 006

Date: 2026-09-27
Decision: Initialize persistent AI project memory in .ai/ directory
Reason: Multiple AI agents and Claude Code sessions have worked on this project. Without a shared state file, each new session starts cold. The .ai/ system provides AGENTS.md (operating instructions), PROJECT_STATE.md, DECISIONS.md, TODO.md, and HANDOFF.md for continuity.
Files affected: AGENTS.md, CLAUDE.md, .ai/PROJECT_STATE.md, .ai/DECISIONS.md, .ai/TODO.md, .ai/HANDOFF.md
Status: Active — update .ai/ files at the end of every development session

---

## Decision 007

Date: 2026-10-08
Decision: Replace SVG/text logo with the official SOVR1N metallic chrome-blue image logo
Reason: Founder-approved metallic serif logo image provided explicitly by the user. The old logo was an inline SVG lightning bolt + gradient CSS text. The image (`/logo-dark.png`, black background) matches the site's dark `#0a0a0f` background — the background blends seamlessly. A `filter:drop-shadow(0 0 32px rgba(74,158,255,0.35))` was added to the hero logo to preserve the blue-glow aesthetic previously achieved via CSS gradient text.
Files affected: public/logo-dark.png (new), public/logo-light.png (new, white background variant), src/pages/index.astro, src/pages/beta.astro, beta.html, public/beta.html
Status: Active — use /logo-dark.png for the site logo on all dark-background pages. Do not revert to SVG/text logo.


## Decision 008 — 2026-10-17

Admin credentials must be transported through headers, never URL query strings.
Required CI checks must propagate errors. Scope dependency overrides to the
affected routing utility instead of forcing a deployment-adapter downgrade.
## Transportation wireframe preview

The four wireframe classes use the existing cargo tier keys in order: Economy uses small, Pickup uses medium, Hotshot uses large, and Commercial uses heavy. Confirm the mapping before promoting the preview.

## Dec. 2 launch decisions

Preserve existing modules. Only Bakersfield is open. Count one normalized email per state and city. Keep counts private; no contacts in the count view. Rentals and Calendar are labeled not yet open.


## 2026-12-07 ? Pricing/copy direction (owner-confirmed in chat)

- Platform fee: **2% on completed transactions across the board** (option C). No monthly subscription fees.
- Signup/login copy: **SOVR1N** capitalized everywhere visible.
- Signup form: keep existing fields, but only **name (first/last), email, password** required; business name/phone optional. Added privacy note: "Your name will only be used during transactions. You can add a screen name later for privacy."
- Login UX: Sign Up button same size as Sign In button; password show/hide toggle added on login + register password fields.
- Rental page requested by email was unavailable; a placeholder "Rentals (coming soon)" module was added to `index.astro` and wired from profile.

## 2026-12-13 — Dec 12 meeting decisions (Jason + Frank)

- Transportation launches with **Class A Economy and Class B Pickup only**. Hotshot and Commercial stay visible but disabled ("Coming later"); the equipment API rejects them. The loads API still accepts all four tiers so old records keep working.
- The marketplace "Add to load board" option stays **disabled and grayed out** until 50 members and the legal/insurance review.
- Sign-up needs **at least one identifier** (full name, business name, or username) and **one contact method** (email, which is also the sign-in). Phone stays optional.
- Profile pictures are stored in Postgres (`users.avatar_data`, data URL ≤300KB) and served by `/api/users/avatar`, so no blob store is needed for beta.
- Market lists items only; Services lists services only. Field lists on both forms, the equipment classes/types, the load-post layout and the homepage icons are **placeholders until Frank sends his specs**.

---

## Decision 009

Date: 2026-12-15
Decision: Platform fee is 2.6% of completed transactions; card processing (Stripe standard, 2.9% + 30 cents) comes out of the seller's price and is shown to the seller before posting.
Reason: Owner moved the fee from 2% to 2.6% in his checklist FAQ update (Dec 13); on Dec 14 he asked for transparency instead of absorbing processing, and a calculator on posts showing price, SOVR1N fee, Stripe fee and what the seller receives. Developer confirmed both by email Dec 14.
Files affected: public/app/fees.js (single source for the rates, used by the browser and api/contracts/generate.js), src/pages/index.astro, public/app.js, public/marketplace.css
Status: Active. Open: cash option (fee and disputes on cash deals), sales tax (CPA), who pays processing on load-board deliveries once card payments exist.
