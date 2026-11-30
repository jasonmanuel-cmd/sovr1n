#!/usr/bin/env node
// ============================================================
// scripts/add-jwt-secret.js — add the app's session-signing secret
// to the local env file.
//
//   node scripts/add-jwt-secret.js
//
// Neon supplies the database and AI Gateway variables; JWT_SECRET is
// the one variable the app itself needs (lib/auth.js signs sign-in
// sessions with it). This generates a random 64-character value and
// writes it to the same file the Neon CLI uses (.env.local, or .env),
// so the whole file can be imported into Vercel in one step.
//
// The value is never printed. Running it again changes nothing —
// replacing the secret would sign every user out.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ROOT, parseEnv, envFilePath } = require('./_env');

const file = envFilePath();
const name = path.relative(ROOT, file);
const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';

const current = parseEnv(existing).find(([key, value]) => key === 'JWT_SECRET' && value);
if (current) {
  console.log(`JWT_SECRET is already set in ${name} - left unchanged.`);
  process.exit(0);
}

const secret = crypto.randomBytes(32).toString('hex');
const eol = existing.includes('\r\n') ? '\r\n' : '\n';

// Fill in an empty `JWT_SECRET=` line when there is one (so the file never
// carries the key twice); otherwise append.
const emptyLine = /^([ \t]*(?:export[ \t]+)?JWT_SECRET[ \t]*=)[ \t]*(?:""|'')?[ \t]*(?=\r?$)/m;
let next;
if (emptyLine.test(existing)) {
  next = existing.replace(emptyLine, `$1${secret}`);
} else {
  // Start on a fresh line, with one blank line before the new entry.
  const lead = !existing ? '' : /\r?\n$/.test(existing) ? eol : eol + eol;
  next = `${existing}${lead}# App session signing (generated locally by scripts/add-jwt-secret.js)${eol}JWT_SECRET=${secret}${eol}`;
}
fs.writeFileSync(file, next);

console.log(`Added JWT_SECRET to ${name} (value not shown).`);
console.log('Next: import that file in Vercel -> Project -> Settings -> Environment Variables.');
