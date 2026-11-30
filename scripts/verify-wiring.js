#!/usr/bin/env node
// ============================================================
// scripts/verify-wiring.js — prove each Neon-wired service works.
//
//   node scripts/verify-wiring.js
//
// Postgres:
//   * If DATABASE_URL is set (e.g. from `neon deploy` / `neon env pull`
//     writing .env.local), runs against that real Neon database.
//   * Otherwise spins up a local embedded Postgres and applies
//     neon/schema.sql (requires: npm i --no-save embedded-postgres).
//
// AI gateway:
//   * If NEON_AI_GATEWAY_BASE_URL + NEON_AI_GATEWAY_TOKEN are set, makes a
//     real gateway call (GET /v1/models + a tiny completion).
//   * Otherwise starts a local stand-in implementing the same
//     OpenAI-compatible contract and runs the real client against it.
//
// In both cases the checks go through the real handlers and lib code
// (register -> login -> profile over lib/db.js + pg; description draft
// over lib/ai-gateway.js + fetch) — only the network endpoint is local.
// ============================================================
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.join(__dirname, '..');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'verify-wiring-local-secret';

process.on('unhandledRejection', err => {
  console.error('unhandledRejection:', err && (err.stack || err.message) || err);
  process.exit(1);
});
process.on('uncaughtException', err => {
  console.error('uncaughtException:', err && (err.stack || err.message) || err);
  process.exit(1);
});

const results = [];
let cleanup = async () => {};
function check(name, cond, extra = '') {
  results.push([name, !!cond, extra]);
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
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

function loadEnvFile(file) {
  const p = path.join(ROOT, file);
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// ---------------------------------------------------------------
// Local AI gateway stand-in (OpenAI-compatible chat completions)
// ---------------------------------------------------------------
function startMockGateway() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'gpt-5-mini', enabled: true }] }));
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
    server.listen(8791, '0.0.0.0', () => resolve(server));
  });
}

// ---------------------------------------------------------------
// Embedded Postgres stand-in
// ---------------------------------------------------------------
async function startEmbeddedPostgres() {
  const EmbeddedPostgres = require('embedded-postgres').default || require('embedded-postgres');
  const dataDir = '/tmp/verify-wiring-pg';
  fs.rmSync(dataDir, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'verify',
    password: 'verify',
    port: 5433,
    persistent: false,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('sovr1n_verify');
  return pg;
}

// ---------------------------------------------------------------
async function main() {
  loadEnvFile('.env.local');
  loadEnvFile('.env');

  let embeddedPg = null;
  let mockGateway = null;
  cleanup = async () => {
    if (mockGateway) mockGateway.close();
    // Close the app pool before tearing down the database it is connected to.
    await require(path.join(ROOT, 'lib', 'db.js')).closePool();
    if (embeddedPg) await embeddedPg.stop().catch(() => {});
  };

  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL not set — starting local embedded Postgres...');
    try {
      embeddedPg = await startEmbeddedPostgres();
      process.env.DATABASE_URL = 'postgres://verify:verify@localhost:5433/sovr1n_verify';
      console.log('  embedded Postgres listening on :5433');
    } catch (err) {
      check('embedded Postgres available', false, (err && err.message) || String(err));
      console.log('\nInstall it with: npm i --no-save embedded-postgres');
      process.exit(1);
    }
  }

  // Apply the schema (idempotent).
  const { Pool } = require('pg');
  const schema = fs.readFileSync(path.join(ROOT, 'neon', 'schema.sql'), 'utf8');
  const admin = new Pool({ connectionString: process.env.DATABASE_URL });
  await admin.query(schema);
  await admin.end();
  check('schema applied (neon/schema.sql)', true);

  // ---- Service 1: Postgres, through the real handlers + lib/db.js ----
  const email = `verify-${Date.now()}@example.com`;
  const reg = await callHandler('api/auth/register.js', {
    method: 'POST', url: '/api/auth/register',
    body: {
      firstName: 'Verify', lastName: 'Wiring', businessName: 'Wiring Co',
      phone: '(661) 555-0199', email, password: 'Secret123',
      city: 'Bakersfield', vehicleClass: 'class-a',
    },
  });
  check('register writes to Postgres', reg.statusCode === 201, `status ${reg.statusCode}`);

  const login = await callHandler('api/auth/login.js', {
    method: 'POST', url: '/api/auth/login',
    body: { email, password: 'Secret123' },
  });
  check('login reads from Postgres + signs JWT', login.statusCode === 200 && !!login.body?.session?.accessToken);

  const token = login.body?.session?.accessToken;
  const profile = await callHandler('api/auth/profile.js', {
    method: 'GET', url: '/api/auth/profile',
    headers: { authorization: `Bearer ${token}` },
  });
  check('profile round-trip keeps signup fields',
    profile.statusCode === 200 &&
    profile.body?.businessName === 'Wiring Co' &&
    profile.body?.vehicleClass === 'class-a',
    `businessName=${profile.body?.businessName} vehicleClass=${profile.body?.vehicleClass}`);

  const health = await callHandler('api/health.js', { method: 'GET', url: '/api/health' });
  check('health reports hasDatabaseUrl', health.body?.env?.hasDatabaseUrl === true);

  // ---- Service 2: AI gateway, through the real lib/ai-gateway.js ----
  let gatewayNote = '';
  if (!process.env.NEON_AI_GATEWAY_BASE_URL || !process.env.NEON_AI_GATEWAY_TOKEN) {
    mockGateway = await startMockGateway();
    process.env.NEON_AI_GATEWAY_BASE_URL = 'http://localhost:8791';
    process.env.NEON_AI_GATEWAY_TOKEN = 'verify-gateway-token';
    gatewayNote = 'local stand-in';
  } else {
    gatewayNote = 'real Neon gateway';
  }

  // Auth against the gateway contract: GET /v1/models (per the skill).
  const modelsRes = await fetch(`${process.env.NEON_AI_GATEWAY_BASE_URL}/v1/models`, {
    headers: { Authorization: `Bearer ${process.env.NEON_AI_GATEWAY_TOKEN}` },
  });
  check(`gateway /v1/models reachable (${gatewayNote})`, modelsRes.ok);

  const ai = await callHandler('api/ai/describe.js', {
    method: 'POST', url: '/api/ai/describe',
    headers: { authorization: `Bearer ${token}` },
    body: { title: 'Oak desk for sale', kind: 'listing', category: 'Furniture', city: 'Bakersfield' },
  });
  check('AI describe handler returns a draft', ai.statusCode === 200 && !!ai.body?.description, ai.body?.description || ai.body?.error || '');

  const health2 = await callHandler('api/health.js', { method: 'GET', url: '/api/health' });
  check('health reports hasAiGateway', health2.body?.env?.hasAiGateway === true);

  // ---- cleanup ----
  await cleanup();

  const failed = results.filter(r => !r[1]).length;
  console.log(failed ? `\n${failed} check(s) FAILED` : `\nAll ${results.length} wiring checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch(async err => {
  console.error('verify-wiring crashed:', err && (err.stack || err.message) || err);
  await cleanup();
  process.exit(1);
});
