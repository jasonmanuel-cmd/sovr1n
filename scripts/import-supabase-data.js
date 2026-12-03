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

let pool = null;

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
      console.warn(`  ! ${table}: HTTP ${res.status} - skipping (${(await res.text()).slice(0, 120)})`);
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
        ${u.city || u.raw_user_meta_data?.city || 'Bakersfield'},
        ${u.avatar_url || u.raw_user_meta_data?.avatar_url || null},
        ${u.roles || []}, ${Boolean(u.is_verified)}, ${u.created_at || new Date().toISOString()}
      )
      ON CONFLICT (id) DO NOTHING
    `;
  }
  return { imported: rows.length, failed: 0 };
}

// The columns of a Neon table and their types, from the catalog.
async function targetColumns(table) {
  const rows = await sql`
    SELECT column_name, data_type FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
  `;
  return new Map(rows.map(r => [r.column_name, r.data_type]));
}

const quoteIdent = name => `"${String(name).replace(/"/g, '""')}"`;

// One complete, parameterised upsert for a row. Only columns that exist in
// the Neon table are written (the two schemas are not identical), and every
// value is bound: column names come from the Neon catalog, never the data.
function buildUpsert(table, row, columns) {
  const names = Object.keys(row).filter(name => columns.has(name));
  if (!names.length) return null;
  const values = names.map(name => {
    const value = row[name];
    const type = columns.get(name);
    // json/jsonb take JSON text; arrays and scalars go through as they are.
    if ((type === 'json' || type === 'jsonb') && value !== null) return JSON.stringify(value);
    return value;
  });
  const conflictTarget = table === 'beta_signups' ? 'email' : 'id';
  if (!names.includes(conflictTarget)) return null;
  const updates = names.filter(name => name !== conflictTarget);
  const text = [
    `INSERT INTO public.${quoteIdent(table)} (${names.map(quoteIdent).join(', ')})`,
    `VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    `ON CONFLICT (${quoteIdent(conflictTarget)}) DO`,
    updates.length
      ? `UPDATE SET ${updates.map(name => `${quoteIdent(name)} = EXCLUDED.${quoteIdent(name)}`).join(', ')}`
      : 'NOTHING',
  ].join(' ');
  return { text, values };
}

// Rows that cannot be written (for example a listing whose owner was never
// imported) are counted and reported, and the import carries on.
async function importRows(table, rows) {
  const columns = await targetColumns(table);
  if (!columns.size) throw new Error(`table ${table} does not exist in the Neon database - run: node scripts/db-push.js`);
  let imported = 0;
  let failed = 0;
  let firstError = '';
  for (const row of rows) {
    const statement = buildUpsert(table, row, columns);
    if (!statement) { failed += 1; firstError = firstError || 'row has no usable columns'; continue; }
    try {
      await pool.query(statement.text, statement.values);
      imported += 1;
    } catch (err) {
      failed += 1;
      firstError = firstError || err.message;
    }
  }
  return { imported, failed, firstError };
}

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) fail('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  if (!DATABASE_URL) fail('Set DATABASE_URL (Neon connection string)');
  pool = new Pool({ connectionString: normalizeConnectionString(DATABASE_URL) });

  console.log(`Supabase -> Neon import (${RUN ? 'LIVE RUN' : 'DRY RUN - pass --run to write'})\n`);

  let failures = 0;
  for (const table of TABLES) {
    process.stdout.write(`Fetching ${table}... `);
    const rows = await fetchAll(table);
    if (rows === null) continue;
    console.log(`${rows.length} row(s)`);

    if (!RUN) {
      if (rows.length) console.log(`  sample: ${JSON.stringify(rows[0]).slice(0, 200)}`);
      continue;
    }

    const result = table === 'users' ? await importUsers(rows) : await importRows(table, rows);
    failures += result.failed;
    console.log(`  imported ${result.imported} row(s) into ${table}` +
      (result.failed ? `; ${result.failed} could not be written (first reason: ${result.firstError})` : ''));
  }

  await pool.end();
  console.log('\nDone. Imported users have unusable passwords (no Supabase auth carry-over).');
  if (failures) process.exitCode = 1;
}

if (require.main === module) {
  main().catch(err => fail(err.message));
}

module.exports = { buildUpsert };
