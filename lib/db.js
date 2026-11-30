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
// `setClient()` swaps the database for a stub in unit tests; the API tests
// themselves run against a real Postgres (see test/helpers/database.js).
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

// ---------------------------------------------------------------
// Composable SQL. `sql` marks a piece of SQL together with its values, so
// optional filters and partial updates can be assembled without ever
// concatenating a value into the statement text:
//
//   const where = [sql`is_active = TRUE`];
//   if (city) where.push(sql`city = ${city}`);
//   await query`SELECT * FROM listings WHERE ${sql.join(where, ' AND ')}`;
//
// Only fragments created by `sql` are inlined; every other value becomes a
// bound parameter.
// ---------------------------------------------------------------
class Fragment {
  constructor(strings, values) {
    this.strings = strings;
    this.values = values;
  }
}

function sql(strings, ...values) {
  return new Fragment(strings, values);
}

sql.join = (fragments, separator = ', ') => {
  if (!fragments.length) return new Fragment([''], []);
  return new Fragment(['', ...Array(fragments.length - 1).fill(separator), ''], fragments);
};

// Resolve nested fragments into one flat template: `strings` has exactly one
// more entry than `values`, like the arguments of a tagged template.
function flatten(strings, values, out = { strings: [''], values: [] }) {
  strings.forEach((part, i) => {
    out.strings[out.strings.length - 1] += part;
    if (i >= values.length) return;
    const value = values[i];
    if (value instanceof Fragment) {
      flatten(value.strings, value.values, out);
    } else {
      out.values.push(value);
      out.strings.push('');
    }
  });
  return out;
}

async function query(strings, ...values) {
  const flat = flatten(strings, values);
  if (client) return client(flat.strings, ...flat.values);
  // Translate the template into a $n-parameterised statement.
  let text = '';
  flat.strings.forEach((part, i) => {
    text += part;
    if (i < flat.values.length) text += `$${i + 1}`;
  });
  const result = await getPool().query(text, flat.values);
  return result.rows;
}

// Attach the embedded `users` object the frontend expects on listing, load,
// and provider rows: `users: { full_name, avatar_url, city }`, or null when
// the owner no longer exists. Pass `fields` to change what is exposed.
const USER_EMBED_COLUMNS = new Set(['full_name', 'avatar_url', 'city', 'email']);

async function attachUsers(rows, foreignKey, fields = ['full_name', 'avatar_url', 'city']) {
  const wanted = fields.filter(field => USER_EMBED_COLUMNS.has(field));
  const ids = [...new Set(rows.map(r => r[foreignKey]).filter(Boolean))];
  const users = ids.length
    ? await query`SELECT id, full_name, avatar_url, city, email FROM users WHERE id = ANY(${ids}::uuid[])`
    : [];
  const byId = new Map(users.map(u => [u.id, u]));
  return rows.map(row => {
    const user = byId.get(row[foreignKey]);
    return {
      ...row,
      users: user ? Object.fromEntries(wanted.map(field => [field, user[field]])) : null,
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
  sql,
  attachUsers,
  setClient,
  closePool,
  normalizeConnectionString,
  toDirectUrl,
};
