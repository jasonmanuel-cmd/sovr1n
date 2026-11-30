#!/usr/bin/env node
// ============================================================
// scripts/verify-wiring.js — prove each Neon-wired service works.
//
//   node scripts/verify-wiring.js          use real services when their
//                                          variables are present, local
//                                          stand-ins otherwise
//   node scripts/verify-wiring.js --real   real Neon services only; a
//                                          missing variable is a failure
//
// Variables come from the environment or from the file the Neon CLI
// writes (.env.local, or .env). Nothing secret is printed.
//
// Postgres:
//   * With DATABASE_URL set, runs against that real Neon database. The
//     schema must already be there (node scripts/db-push.js); this script
//     does not change it. The one test account it creates is deleted at
//     the end.
//   * Otherwise starts a local embedded Postgres and applies
//     neon/schema.sql (requires: npm i --no-save embedded-postgres).
//
// AI gateway:
//   * With NEON_AI_GATEWAY_BASE_URL + NEON_AI_GATEWAY_TOKEN set, calls the
//     real gateway (GET /v1/models + one short completion).
//   * Otherwise starts a local stand-in implementing the same
//     OpenAI-compatible contract and runs the real client against it.
//
// In both cases the checks go through the real handlers and lib code
// (register -> login -> profile over lib/db.js + pg; description draft
// over lib/ai-gateway.js + fetch) — only the network endpoint differs.
// ============================================================
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { ROOT, loadEnvFiles, describeTarget, describeError, isNetworkError } = require('./_env');

const REQUIRE_REAL = process.argv.includes('--real');
const MOCK_GATEWAY_PORT = 8791;
const EMBEDDED_PG_PORT = 5433;

process.on('unhandledRejection', err => {
  console.error('unhandledRejection:', (err && err.stack) || describeError(err));
  process.exit(1);
});
process.on('uncaughtException', err => {
  console.error('uncaughtException:', (err && err.stack) || describeError(err));
  process.exit(1);
});

const results = [];
function check(name, cond, extra = '') {
  results.push([name, !!cond]);
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  return !!cond;
}

// Things to undo/close when the run ends, newest first.
const teardown = [];
async function runTeardown() {
  while (teardown.length) {
    const step = teardown.pop();
    try {
      await step();
    } catch (err) {
      console.error('cleanup step failed:', describeError(err));
    }
  }
}

// ---------------------------------------------------------------
// Minimal Vercel-style req/res doubles (same as test/api.test.js)
// ---------------------------------------------------------------
function mockReq(overrides = {}) {
  return {
    method: 'GET',
    headers: {},
    query: {},
    body: {},
    socket: { remoteAddress: '127.0.0.1' },
    url: overrides.url || '/api/x',
    ...overrides,
  };
}
function mockRes() {
  return {
    statusCode: null, headers: {}, body: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    setHeader(k, v) { this.headers[k] = v; return this; },
  };
}
async function callHandler(relPath, reqOverrides) {
  const abs = path.join(ROOT, relPath);
  delete require.cache[require.resolve(abs)];
  const handler = require(abs);
  const req = mockReq(reqOverrides);
  const res = mockRes();
  await Promise.resolve(handler(req, res));
  return res;
}

// ---------------------------------------------------------------
// Local AI gateway stand-in (OpenAI-compatible chat completions)
// ---------------------------------------------------------------
function startMockGateway() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-5-mini', enabled: true }] }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => {
          const auth = req.headers.authorization || '';
          if (auth !== 'Bearer verify-gateway-token') {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'bad token' }));
            return;
          }
          const parsed = JSON.parse(body || '{}');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            choices: [{ message: { role: 'assistant', content: 'A sturdy oak desk in good condition, great for a home office.' } }],
            _echo_model: parsed.model,
          }));
        });
        return;
      }
      res.writeHead(404); res.end();
    });
    server.on('error', reject);
    server.listen(MOCK_GATEWAY_PORT, '127.0.0.1', () => resolve(server));
  });
}

// ---------------------------------------------------------------
// Embedded Postgres stand-in
// ---------------------------------------------------------------
async function startEmbeddedPostgres() {
  const EmbeddedPostgres = require('embedded-postgres').default || require('embedded-postgres');
  const dataDir = path.join(os.tmpdir(), 'verify-wiring-pg');
  fs.rmSync(dataDir, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'verify',
    password: 'verify',
    port: EMBEDDED_PG_PORT,
    persistent: false,
    onLog: () => {}, // the server's own startup/shutdown chatter
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('sovr1n_verify');
  return pg;
}

// ---------------------------------------------------------------
// Service 1: Postgres, through the real handlers + lib/db.js.
// Returns the signed-in test user's token (or null when sign-in
// could not be reached).
// ---------------------------------------------------------------
async function checkPostgres() {
  const real = Boolean(process.env.DATABASE_URL);

  if (!real) {
    if (REQUIRE_REAL) {
      console.log('\nPostgres');
      check('DATABASE_URL is set', false,
        'not in the environment, .env.local, or .env - run `neon link` or `neon env pull` in this folder first');
      return null;
    }
    console.log('\nPostgres - DATABASE_URL not set, starting a local embedded Postgres');
    let embedded;
    try {
      embedded = await startEmbeddedPostgres();
    } catch (err) {
      check('embedded Postgres available', false, describeError(err));
      console.log('Install it with: npm i --no-save embedded-postgres');
      return null;
    }
    teardown.push(() => embedded.stop().catch(() => {}));
    process.env.DATABASE_URL = `postgres://verify:verify@localhost:${EMBEDDED_PG_PORT}/sovr1n_verify`;
  } else {
    console.log(`\nPostgres - real database: ${describeTarget(process.env.DATABASE_URL)}`);
  }

  const { Client } = require('pg');
  const db = require(path.join(ROOT, 'lib', 'db.js'));
  // Close the app pool before the database it is connected to goes away.
  teardown.push(() => db.closePool());

  // Housekeeping (schema check, test-account removal) uses the direct
  // connection, per the Neon skills; the handlers use the pooled one.
  const directUrl = process.env.DATABASE_URL_UNPOOLED || db.toDirectUrl(process.env.DATABASE_URL);
  const admin = new Client({
    connectionString: db.normalizeConnectionString(directUrl),
    connectionTimeoutMillis: 20000,
  });
  admin.on('error', err => console.error('database connection error:', describeError(err)));
  try {
    await admin.connect();
  } catch (err) {
    const hint = err.code === '28P01' || isNetworkError(err)
      ? ' - check your internet connection, then run `neon env pull` to refresh the connection string'
      : '';
    check('database is reachable', false, `${describeError(err)}${hint}`);
    return null;
  }
  teardown.push(() => admin.end().catch(() => {}));

  if (!real) {
    await admin.query(fs.readFileSync(path.join(ROOT, 'neon', 'schema.sql'), 'utf8'));
  }
  const { rows } = await admin.query(
    `SELECT count(*)::int AS n, coalesce(bool_or(table_name = 'users'), false) AS has_users
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
  );
  const schemaReady = check('schema is in place', rows[0].has_users,
    rows[0].has_users ? `${rows[0].n} tables` : 'no users table yet - run: node scripts/db-push.js');
  if (!schemaReady) return null;

  const email = `verify-${Date.now()}@example.com`;
  const reg = await callHandler('api/auth/register.js', {
    method: 'POST', url: '/api/auth/register',
    body: {
      firstName: 'Verify', lastName: 'Wiring', businessName: 'Wiring Co',
      phone: '(661) 555-0199', email, password: 'Secret123',
      city: 'Bakersfield', vehicleClass: 'class-a',
    },
  });
  const registered = check('register writes to Postgres', reg.statusCode === 201,
    reg.statusCode === 500
      ? 'status 500 - the reason is on the [Register] line above; if it names a missing column or table, run: node scripts/db-push.js'
      : `status ${reg.statusCode}`);
  if (registered) {
    // Leave no test data behind (profiles rows cascade from users).
    teardown.push(async () => {
      const del = await admin.query('DELETE FROM users WHERE email = $1', [email]);
      check('test account removed', del.rowCount === 1);
    });
  }

  const login = await callHandler('api/auth/login.js', {
    method: 'POST', url: '/api/auth/login',
    body: { email, password: 'Secret123' },
  });
  const token = (login.body && login.body.session && login.body.session.accessToken) || null;
  check('login reads from Postgres + signs JWT', login.statusCode === 200 && !!token, `status ${login.statusCode}`);

  const profile = await callHandler('api/auth/profile.js', {
    method: 'GET', url: '/api/auth/profile',
    headers: { authorization: `Bearer ${token}` },
  });
  const body = profile.body || {};
  check('profile round-trip keeps signup fields',
    profile.statusCode === 200 && body.businessName === 'Wiring Co' && body.vehicleClass === 'class-a',
    `businessName=${body.businessName} vehicleClass=${body.vehicleClass}`);

  const health = await callHandler('api/health.js', { method: 'GET', url: '/api/health' });
  check('health reports hasDatabaseUrl', health.body && health.body.env && health.body.env.hasDatabaseUrl === true);

  return token;
}

// ---------------------------------------------------------------
// Service 2: AI gateway, through the real lib/ai-gateway.js.
// ---------------------------------------------------------------
async function checkGateway(token) {
  const real = Boolean(process.env.NEON_AI_GATEWAY_BASE_URL && process.env.NEON_AI_GATEWAY_TOKEN);

  if (!real) {
    if (REQUIRE_REAL) {
      console.log('\nAI Gateway');
      check('AI Gateway variables are set', false,
        'NEON_AI_GATEWAY_BASE_URL / NEON_AI_GATEWAY_TOKEN not found - run `neon deploy`, then `neon env pull`');
      return;
    }
    const server = await startMockGateway();
    teardown.push(() => new Promise(resolve => server.close(resolve)));
    process.env.NEON_AI_GATEWAY_BASE_URL = `http://127.0.0.1:${MOCK_GATEWAY_PORT}`;
    process.env.NEON_AI_GATEWAY_TOKEN = 'verify-gateway-token';
  }

  const gateway = require(path.join(ROOT, 'lib', 'ai-gateway.js'));
  const model = gateway.defaultModel();
  console.log(`\nAI Gateway - ${real ? 'real Neon gateway' : 'local stand-in'} (model ${model})`);

  // Auth against the gateway contract: GET /v1/models (per the skill). It
  // also reports which models this account can actually call.
  let models = null;
  let problem = '';
  try {
    models = await gateway.listModels();
  } catch (err) {
    problem = err.status === 401
      ? 'HTTP 401 - the saved token was rejected; run `neon env pull` to refresh it'
      : describeError(err);
  }
  const enabled = (models || []).filter(m => m && m.enabled !== false);
  check('gateway /v1/models reachable', !!models,
    models ? `${models.length} models listed, ${enabled.length} enabled` : problem);

  if (models && enabled.length === 0) {
    const blocked = models.find(m => m && m.unavailable_reason) || {};
    const reason = blocked.unavailable_reason || 'no model is enabled';
    const fix = reason === 'paid_plan_required'
      ? ' - no plan upgrade needed: add a payment card and buy AI Gateway credits'
      : '';
    check('gateway has an enabled model', false,
      `${reason}${fix}${blocked.recovery_url ? ` at ${blocked.recovery_url}` : ''}`);
  } else if (models) {
    const wanted = models.find(m => m && m.id === model);
    const usable = Boolean(wanted && wanted.enabled !== false);
    check(`model ${model} is enabled`, usable, usable ? '' : wanted
      ? `${wanted.unavailable_reason || 'disabled for this account'}`
      : `not in this branch's catalog - enabled models include ${enabled.slice(0, 6).map(m => m.id).join(', ')}; set AI_MODEL to one of them`);
  }

  if (token) {
    const ai = await callHandler('api/ai/describe.js', {
      method: 'POST', url: '/api/ai/describe',
      headers: { authorization: `Bearer ${token}` },
      body: { title: 'Oak desk for sale', kind: 'listing', category: 'Furniture', city: 'Bakersfield' },
    });
    const draft = ai.body && ai.body.description;
    let note = draft || `status ${ai.statusCode}`;
    if (!draft) {
      // Ask the client directly so the gateway's own reason shows up here.
      try {
        await gateway.chatComplete({ messages: [{ role: 'user', content: 'Reply with the single word: ok' }] });
      } catch (err) {
        note = `${err.message}${err.detail ? ` - ${err.detail}` : ''}`;
      }
    }
    check('AI describe handler returns a draft', ai.statusCode === 200 && !!draft, note);
  } else {
    // No signed-in user to call the handler with; still prove the client.
    let note = '';
    let ok = false;
    try {
      note = await gateway.chatComplete({
        messages: [{ role: 'user', content: 'Write one short sentence describing an oak desk.' }],
      });
      ok = true;
    } catch (err) {
      note = `${err.message}${err.detail ? ` - ${err.detail}` : ''}`;
    }
    check('AI gateway returns a completion (direct client call)', ok, note);
  }

  const health = await callHandler('api/health.js', { method: 'GET', url: '/api/health' });
  check('health reports hasAiGateway', health.body && health.body.env && health.body.env.hasAiGateway === true);
}

// ---------------------------------------------------------------
async function main() {
  const loaded = loadEnvFiles();
  console.log(`Env files: ${loaded.length ? loaded.join(', ') : 'none found (.env.local / .env)'}`);
  // Sessions in this run are signed and verified locally, so any secret works.
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'verify-wiring-local-secret';

  try {
    const token = await checkPostgres();
    await checkGateway(token);
  } finally {
    await runTeardown();
  }

  const failed = results.filter(r => !r[1]).length;
  console.log(failed
    ? `\n${failed} of ${results.length} checks FAILED`
    : `\nAll ${results.length} wiring checks passed`);
  finish(failed ? 1 : 0);
}

// Everything is closed by now, so the process ends on its own; the timer is
// only a backstop in case something is still holding it open.
function finish(code) {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 3000).unref();
}

main().catch(async err => {
  console.error('verify-wiring crashed:', (err && err.stack) || describeError(err));
  await runTeardown();
  finish(1);
});
