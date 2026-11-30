// ============================================================
// lib/db.js — Neon Postgres access layer.
//
// Per the Neon agent skills (neon-postgres): on Vercel use
// node-postgres (`pg`) with Vercel Fluid compute and
// `attachDatabasePool` from @vercel/functions, and point the app at
// the pooled DATABASE_URL (DATABASE_URL_UNPOOLED is for migrations —
// see neon/schema.sql and the db:push script).
//
// Every handler runs plain parameterised SQL through `query`:
//
//   const rows = await query`SELECT * FROM listings WHERE city = ${city}`;
//
// Tests replace the client with `setClient()` — see test/api.test.js.
// ============================================================
const { Pool } = require('pg');
const { attachDatabasePool } = require('@vercel/functions');

let pool = null;
let client = null; // test seam

function setClient(fn) {
  client = fn;
}

function getPool() {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('Missing DATABASE_URL');
    }
    pool = new Pool({ connectionString: url, max: 5 });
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

module.exports = { query, attachUsers, setClient, closePool };
