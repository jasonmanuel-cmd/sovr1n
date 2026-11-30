#!/usr/bin/env node
// ============================================================
// scripts/import-supabase-data.js — one-shot Supabase → Neon import.
//
// The site runs on Neon now ("fresh start"). This tool exists so the
// old beta signups and marketplace content can be pulled over later,
// once the Supabase org billing is settled and the paused project can
// be queried again.
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... DATABASE_URL=... \
//     node scripts/import-supabase-data.js [--run]
//
// Without --run this is a DRY RUN: it prints what would be imported.
// Secrets stay in environment variables — never commit them.
//
// Notes:
//   * Supabase auth users had no local passwords. Imported users get a
//     random, unusable password_hash; they cannot log in until they use
//     a password reset flow (or re-register with a different email).
//   * beta_signups rows dedupe on email (the table's UNIQUE constraint).
//   * Rows are fetched from the Supabase REST API in pages of 1000.
// ============================================================

const { Pool } = require('pg');
const { normalizeConnectionString } = require('../lib/db');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Bulk tooling runs over the direct (unpooled) connection, per the
// Neon agent skills: DATABASE_URL_UNPOOLED for migrations/imports.
const DATABASE_URL = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const RUN = process.argv.includes('--run');

const TABLES = [
  'users',
  'profiles',
  'beta_signups',
  'listings',
  'service_providers',
  'loads',
  'reviews',
  'orders',
];

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

if (!SUPABASE_URL || !SERVICE_KEY) fail('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
if (!DATABASE_URL) fail('Set DATABASE_URL (Neon connection string)');

const pool = new Pool({ connectionString: normalizeConnectionString(DATABASE_URL) });

// Tagged-template query helper with $n placeholders (same shape as lib/db.js).
function sql(strings, ...values) {
  let text = '';
  strings.forEach((part, i) => {
    text += part;
    if (i < values.length) text += `$${i + 1}`;
  });
  return pool.query(text, values).then(r => r.rows);
}

async function fetchAll(table) {
  const rows = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?select=*&offset=${from}&limit=${pageSize}`;
    const res = await fetch(url, {
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
      },
    });
    if (!res.ok) {
      console.warn(`  ! ${table}: HTTP ${res.status} — skipping (${(await res.text()).slice(0, 120)})`);
      return null;
    }
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows;
}

function unusablePasswordHash() {
  return `scrypt$imported$${require('node:crypto').randomBytes(32).toString('hex')}`;
}

async function importUsers(rows) {
  for (const u of rows) {
    await sql`
      INSERT INTO users (id, email, password_hash, full_name, phone, city, avatar_url, roles, is_verified, created_at)
      VALUES (
        ${u.id}, ${u.email || `${u.id}@imported.invalid`}, ${unusablePasswordHash()},
        ${u.raw_user_meta_data?.full_name || u.full_name || ''},
        ${u.phone || u.raw_user_meta_data?.phone || null},
        ${u.raw_user_meta_data?.city || 'Bakersfield'},
        ${u.avatar_url || u.raw_user_meta_data?.avatar_url || null},
        ${u.roles || []}, ${Boolean(u.is_verified)}, ${u.created_at || new Date().toISOString()}
      )
      ON CONFLICT (id) DO NOTHING
    `;
  }
}

async function main() {
  console.log(`Supabase → Neon import (${RUN ? 'LIVE RUN' : 'DRY RUN — pass --run to write'})\n`);

  for (const table of TABLES) {
    process.stdout.write(`Fetching ${table}... `);
    const rows = await fetchAll(table);
    if (rows === null) continue;
    console.log(`${rows.length} row(s)`);

    if (!RUN) {
      if (rows.length) console.log(`  sample: ${JSON.stringify(rows[0]).slice(0, 200)}`);
      continue;
    }

    if (table === 'users') {
      await importUsers(rows);
    } else {
      for (const row of rows) {
        const cols = Object.keys(row);
        if (!cols.length) continue;
        const values = cols.map(c => row[c]);
        const conflictTarget = table === 'beta_signups' ? 'email' : 'id';
        const sets = cols.map(c => `${c} = EXCLUDED.${c}`).join(', ');
        const colList = cols.join(', ');
        const slots = cols.map((_, i) => `$${i + 1}`).join(', ');
        await sql(
          [`INSERT INTO ${table} (${colList}) VALUES (`, `) ON CONFLICT (${conflictTarget}) DO UPDATE SET ${sets}`],
          ...values
        );
      }
    }
    console.log(`  imported ${rows.length} row(s) into ${table}`);
  }

  await pool.end();
  console.log('\nDone. Imported users have unusable passwords (no Supabase auth carry-over).');
}

main().catch(err => fail(err.message));
