#!/usr/bin/env node
// ============================================================
// scripts/db-push.js — create/update the tables on Neon.
//
//   node scripts/db-push.js        (or: npm run db:push)
//
// Applies neon/schema.sql. Works on Windows, macOS, and Linux with
// no psql install. Safe to run again: every statement in the schema
// is "create if missing".
//
// The connection string comes from the environment or from the file
// the Neon CLI writes (.env.local, or .env). Per the Neon agent
// skills, schema changes use the DIRECT connection
// (DATABASE_URL_UNPOOLED), not the pooled one the app uses.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { ROOT, loadEnvFiles, describeTarget, describeError, isNetworkError } = require('./_env');
const { normalizeConnectionString, toDirectUrl } = require('../lib/db');

async function main() {
  const loaded = loadEnvFiles();

  const pooled = process.env.DATABASE_URL;
  const direct = process.env.DATABASE_URL_UNPOOLED || (pooled && toDirectUrl(pooled));
  if (!direct) {
    console.error('No database connection string found.');
    console.error(`Looked in the environment and in: ${loaded.length ? loaded.join(', ') : '.env.local, .env (neither exists)'}`);
    console.error('Run `neon link` (or `neon env pull`) in this folder first, then run this again.');
    process.exit(1);
  }

  const schemaFile = path.join(ROOT, 'neon', 'schema.sql');
  const schema = fs.readFileSync(schemaFile, 'utf8');

  console.log('Applying neon/schema.sql');
  console.log(`  database: ${describeTarget(direct)}`);

  const client = new Client({
    connectionString: normalizeConnectionString(direct),
    // Long enough for an idle Neon database to wake up, short enough that a
    // blocked network fails with a message instead of hanging.
    connectionTimeoutMillis: 20000,
  });
  // A dropped connection must end the run with a message, not a stack trace.
  client.on('error', err => {
    console.error(`Database connection error: ${describeError(err)}`);
    process.exit(1);
  });

  await client.connect();
  try {
    // One round trip, one implicit transaction: either the whole schema
    // applies or nothing changes.
    await client.query(schema);
    const { rows } = await client.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`
    );
    console.log(`\nDone. ${rows.length} tables in the database:`);
    console.log(`  ${rows.map(r => r.table_name).join(', ')}`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch(err => {
  console.error(`\nSchema push failed: ${describeError(err)}`);
  if (err.position) console.error(`  (at character ${err.position} of neon/schema.sql)`);
  if (isNetworkError(err)) {
    console.error('  Could not reach the database. Check your internet connection, then run `neon env pull` to refresh the connection string and try again.');
    console.error('  If it still fails, this network may block database connections (port 5432). The same result without this script:');
    console.error('  Neon Console -> SQL Editor -> paste the contents of neon/schema.sql -> Run.');
  }
  if (err.code === '28P01') {
    console.error('  The saved password was rejected. Run `neon env pull` to refresh it, then try again.');
  }
  process.exit(1);
});
