// ============================================================
// lib/db.js — Neon Postgres access layer.
//
// Uses the @neondatabase/serverless HTTP driver, which is designed
// for serverless functions (no connection pooling to manage).
//
// Every handler runs plain parameterised SQL through `query`:
//
//   const rows = await query`SELECT * FROM listings WHERE city = ${city}`;
//
// Tests replace the client with `setClient()` — see test/api.test.js.
// ============================================================
const { neon } = require('@neondatabase/serverless');

let client = null;

function setClient(fn) {
  client = fn;
}

function getClient() {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('Missing DATABASE_URL');
    }
    client = neon(url);
  }
  return client;
}

async function query(strings, ...values) {
  return getClient()(strings, ...values);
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
    const { users_full_name, users_avatar_url, users_city, ...rest } = row;
    const user = byId.get(row[foreignKey]);
    return {
      ...rest,
      users: user
        ? { full_name: user.full_name, avatar_url: user.avatar_url, city: user.city }
        : null,
    };
  });
}

module.exports = { query, attachUsers, setClient };
