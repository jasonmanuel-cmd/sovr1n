# SOVR1N launch pass
- Base: published GitHub main e6bd339 (Neon); do not mix in old local changes.
- Home: replace only the Astro landing surface with Frank's centered wordmark, mission slot, beta badge, state/city, a quiet two-column menu and centered calendar. Retain existing app modules, sign-in, navigation and Chrome tokens.
- Market gate: only Bakersfield (CA) is currently open; existing account profile cities and load pickup/drop-off data are not altered. No map or trending on homepage. Unsupported rentals/calendar link states are explicit, not fake features.
- Request a city: neutral form to first-party API; server validation, normalized distinct email per city/state; days or values not fabricated. Admin-only aggregate counts on a standalone page, no personal info in the response. Idempotent Neon schema; never run against production from this checkout.
- Keep current checkout and notification behavior untouched until Frank's Stripe sandbox account and approved payment scenario are confirmed. No live charges or mail sends in local QA.
- Per Frank's meeting, legal/pricing copy goes through his review; don't alter terms or promise coverage.
- Verify with tests, built HTML, and desktop/phone preview; distinguish mocked fixture journeys from actual service verification.
## Review, launch and rollback
- Source: Frank’s homepage/profile sketches and December 2 meeting. Mission wording supplied by Jay verbatim. Homepage is national in voice, not in live availability.
- Rentals and Community Calendar are labeled not open. The profile and Transportation keep working paths; sample listings from Frank's drawing are not seeded.
- Apply the additive city requests table to an isolated Neon branch before any staging verification. Legacy links, accounts, loads, and data are not migrated or removed. Before production, take a Neon point-in-time restore checkpoint; roll back the application separately and preserve recorded city requests. Back up the preview branch if reviewing data changes; never point local or preview tests at the live database.
- Verify /beta/city-requests.html with approved admin access and one synthetic submission, then retry the same city/email and verify the count does not rise. Confirm the unauthenticated API reveals no counts. The admin key goes in a header only. Test without real customer emails.
- Stripe and Resend: identify the exact Stripe sandbox/account and agreed checkout scenario before running a test charge. No new live payment features, financial terms, keys, or payment settings in this pass. Verify success/cancellation and a matching application record once checkout is scoped. Verify the intended Resend sender domain and send only to an approved internal test inbox. Receipt is separate from DNS verification.
- Frank reviews FAQ, Terms and About/pricing before production. Do not share a preview externally until Jay approves. No production deployment from this pass.
