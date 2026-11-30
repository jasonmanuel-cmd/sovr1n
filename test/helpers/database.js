// ============================================================
// test/helpers/database.js — a real Postgres for the API tests.
//
// The handlers are tested against an actual Postgres server through
// the same driver (pg) the app uses, so a statement Postgres would
// reject fails the test too.
//
// Where the server comes from, in order:
//   1. TEST_DATABASE_URL — any empty Postgres database you point it at
//      (never a database with real data: tables are emptied between tests).
//   2. The embedded-postgres package, when it is installed
//      (npm i --no-save embedded-postgres): a throwaway server on a free
//      port, removed when the tests finish.
//   3. Neither: start() returns null and the caller skips its tests.
// ============================================================
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function startEmbedded() {
  let EmbeddedPostgres;
  try {
    const mod = require('embedded-postgres');
    EmbeddedPostgres = mod.default || mod;
  } catch {
    return null;
  }
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sovr1n-test-pg-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'test',
    password: 'test',
    port,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();
  await server.createDatabase('sovr1n_test');
  return {
    url: `postgres://test:test@127.0.0.1:${port}/sovr1n_test`,
    stop: async () => {
      await server.stop().catch(() => {});
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

// Start (or connect to) the test database and apply neon/schema.sql.
// Returns null when no Postgres is available.
async function start() {
  let url = process.env.TEST_DATABASE_URL || '';
  let stopServer = async () => {};
  if (!url) {
    const embedded = await startEmbedded();
    if (!embedded) return null;
    url = embedded.url;
    stopServer = embedded.stop;
  }

  const admin = new Client({ connectionString: url });
  await admin.connect();
  await admin.query(fs.readFileSync(path.join(ROOT, 'neon', 'schema.sql'), 'utf8'));
  const { rows } = await admin.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  );
  const tables = rows.map(r => `public."${r.table_name}"`).join(', ');

  return {
    url,
    // Run a statement directly (fixtures and assertions).
    sql: async (text, params = []) => (await admin.query(text, params)).rows,
    // Empty every table.
    reset: async () => { await admin.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`); },
    stop: async () => {
      await admin.end().catch(() => {});
      await stopServer();
    },
  };
}

module.exports = { start };
