# PROJECT OPERATING INSTRUCTIONS

Before modifying this repository:

1. Read this entire file.
2. Read `.ai/PROJECT_STATE.md`.
3. Read `.ai/DECISIONS.md`.
4. Read `.ai/TODO.md`.
5. Read `.ai/HANDOFF.md`.
6. Inspect the existing code before proposing changes.
7. Check `git status` and current branch.

## SOURCE OF TRUTH

The current repository and its Git history are authoritative.

Do not recreate, redesign, restructure, or replace existing work merely
because another implementation seems preferable.

Preserve existing:
- design (Chrome Design System — dark theme, #0a0a0f, #4a9eff, Space Grotesk + Inter)
- architecture (vanilla HTML/JS frontend, Vercel serverless /api/ functions)
- functionality
- styling
- integrations

unless explicitly instructed otherwise.

## PERMANENT CONSTRAINTS — NON-NEGOTIABLE

The personal details and brand of a former, unrelated client must NEVER
appear in any file in this repository: their name (any spelling), real-estate
license number, email, phone, street address, and business brand or domain.

The exact list is held privately by the project owner and is deliberately
not written here, so this file does not itself leak it. If you are unsure
whether a name, number, or brand is covered, ask the owner before adding it.

This is a hard constraint from the project owner. No exception. No "temporary" or "test" use.

## BEFORE MAKING CHANGES

Explain:
- what currently exists
- what you intend to change
- which files will change

Do not assume unfinished work should be replaced.

## KEY ARCHITECTURE NOTES

- `beta.html` (project root) and `public/beta.html` MUST always be identical.
  Vercel merges public/ into the web root — both copies are required for routing.
- Frontend JS lives only in `public/app/` (the old root `app/` copy was removed
  2026-12-15). `public/app/config.js` is loaded client-side. Never put secrets there.
- Backend data is Neon Postgres (PR #41). Schema is `neon/schema.sql`, applied with
  `node scripts/db-push.js` BEFORE deploying code that needs new columns.
  The old Supabase project (pebqmuumwygrpjofdwfy) is no longer used by the app.

## AFTER COMPLETING WORK

Update:

`.ai/PROJECT_STATE.md`
`.ai/DECISIONS.md` if architectural or product decisions were made
`.ai/TODO.md`
`.ai/HANDOFF.md`

HANDOFF.md must contain enough information for another AI agent on
another computer to continue the project without access to this conversation.

Never place passwords, API keys, tokens, service-role keys,
or other secrets in these files. Environment-variable names are allowed, values are not.

## GIT SAFETY

Never:
- force push to main
- reset --hard without committing/stashing first
- delete branches without confirmation
- overwrite uncommitted work

Always run `git status` before any destructive git operation.

Before finishing, report:
- files changed
- tests/build performed
- current Git status
- recommended next action
