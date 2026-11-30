// ============================================================
// lib/db.js — Neon Postgres access layer.
//
// Per the Neon agent skills (neon-postgres): on Vercel use
// node-postgres (`pg`) with Vercel Fluid compute and
// `attachDatabasePool` from @vercel/functions, and point the app at
// the pooled DATABASE_URL (DATABASE_URL_UNPOOLED is for migrations —
// see neon/schema.sql and scripts/db-push.js).
//
// Every handler runs plain parameterised SQL through `query`:
//
//   const rows = await query`SELECT * FROM listings WHERE city = ${city}`;
//
// Tests replace the client with `setClient()` — see test/api.test.js.
// ============================================================
const { Pool } = require('pg');
const { attachDatabasePool } = require('@vercel/functions');
const { env } = require('./env');

let pool = null;
let client = null; // test seam

function setClient(fn) {
  client = fn;
}

// Neon connection strings say `sslmode=require`. node-postgres already
// verifies the certificate for that mode, but warns that the meaning will
// change in its next major version. Asking for `verify-full` explicitly
// keeps today's checks and skips the warning (per the Neon agent skills).
function normalizeConnectionString(url) {
  return String(url).replace(/([?&])sslmode=require(?=&|$)/, '$1sslmode=verify-full');
}

// Neon's pooled host is the direct host plus a `-pooler` suffix on the
// endpoint id. Schema changes should use the direct host, so derive it when
// only the pooled URL is available.
function toDirectUrl(url) {
  const text = String(url);
  const parts = text.match(/^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i);
  if (!parts) return text;
  const [, scheme, authority, rest] = parts;
  // The host starts after the last "@"; never touch the user or password.
  const at = authority.lastIndexOf('@') + 1;
  const host = authority.slice(at).replace(/^([^.:]+)-pooler\./, '$1.');
  return scheme + authority.slice(0, at) + host + rest;
}

function getPool() {
  if (!pool) {
    const url = env('DATABASE_URL');
    if (!url) {
      throw new Error('Missing DATABASE_URL');
    }
    pool = new Pool({
      connectionString: normalizeConnectionString(url),
      max: 5,
      // Fail a request quickly when the database cannot be reached instead
      // of holding it open until the function times out.
      connectionTimeoutMillis: 10000,
    });
    // A dropped idle connection (network blip, compute scaling to zero) is
    // reported here; without a listener it would crash the function instance.
    pool.on('error', err => console.error('[db] idle connection error:', err.message));
    // Fluid-compute lifecycle hook (safe no-op outside Vercel).
    attachDatabasePool(pool);
  }
  return pool;
}

async function query(strings, ...values) {
  if (client) return client(strings, ...values);
  // Translate the tagged template into a $n-parameterised statement.
  let text = '';
  strings.forEach((part, i) => {
    text += part;
    if (i < values.length) text += `$${i + 1}`;
  });
  const result = await getPool().query(text, values);
  return result.rows;
}

// Attach the embedded `users` object the frontend expects
// (listings/loads/providers rows carry `users: { full_name, ... }`).
async function attachUsers(rows, foreignKey) {
  const ids = [...new Set(rows.map(r => r[foreignKey]).filter(Boolean))];
  if (!ids.length) return rows;
  const users = await query`
    SELECT id, full_name, avatar_url, city FROM users WHERE id = ANY(${ids})
  `;
  const byId = new Map(users.map(u => [u.id, u]));
  return rows.map(row => {
    const user = byId.get(row[foreignKey]);
    return {
      ...row,
      users: user
        ? { full_name: user.full_name, avatar_url: user.avatar_url, city: user.city }
        : null,
    };
  });
}

async function closePool() {
  const p = pool;
  pool = null;
  if (p) await p.end().catch(() => {});
}

module.exports = {
  query,
  attachUsers,
  setClient,
  closePool,
  normalizeConnectionString,
  toDirectUrl,
};
